import type { IncomingMessage } from "node:http";
import {
  ErrorCode,
  MessageType,
  parseMessage,
  type ProtocolMessage,
  type RevealMessage,
  type SaveCommentsMessage,
  type SearchElementMessage,
} from "@click-to-code/protocol";
import { WebSocket, WebSocketServer, type RawData } from "ws";
import { isLoopbackHost, tokensMatch } from "./network-config.js";
import { ServerState } from "./server-state.js";

const TOKEN_HEADER = "x-click-to-code-token";
const HTTP_UNAUTHORIZED = 401;

/**
 * Result returned by the extension reveal handler for a single request.
 */
export type RevealHandlerResult =
  | { ok: true; file: string }
  | { ok: false; code: ErrorCode; message: string };

/**
 * Snapshot describing the current status of the WebSocket server.
 */
export interface ServerSnapshot {
  state: ServerState;
  host: string;
  port: number;
  clientCount: number;
  tokenRequired: boolean;
  errorMessage?: string;
}

/**
 * Options passed when constructing a RevealServer instance.
 */
export interface RevealServerOptions {
  onReveal: (message: RevealMessage) => Promise<RevealHandlerResult>;
  onSearchElement?: (message: SearchElementMessage) => Promise<RevealHandlerResult>;
  onSaveComments?: (message: SaveCommentsMessage) => Promise<RevealHandlerResult>;
  onStateChange?: (snapshot: ServerSnapshot) => void;
}

/**
 * Extracts a client token from either the WebSocket URL query (`?token=...`)
 * or the `x-click-to-code-token` HTTP upgrade header.
 *
 * @param req - Incoming HTTP upgrade request.
 * @returns Token string when present, otherwise undefined.
 */
function extractClientToken(req: IncomingMessage): string | undefined {
  const headerValue = req.headers[TOKEN_HEADER];
  if (typeof headerValue === "string" && headerValue.length > 0) {
    return headerValue;
  }

  const rawUrl = req.url;
  if (!rawUrl) {
    return undefined;
  }

  try {
    const parsedUrl = new URL(rawUrl, "http://localhost");
    const queryToken = parsedUrl.searchParams.get("token");
    return queryToken ?? undefined;
  } catch {
    return undefined;
  }
}

/**
 * Local WebSocket server that receives element reveal messages from the
 * Chrome extension and dispatches them to VS Code.
 */
export class RevealServer {
  private wss: WebSocketServer | null = null;
  private state: ServerState = ServerState.Stopped;
  private host = "127.0.0.1";
  private port = 9123;
  private token = "";
  private tokenRequired = false;
  private errorMessage: string | undefined;
  private readonly options: RevealServerOptions;

  constructor(options: RevealServerOptions) {
    this.options = options;
  }

  /**
   * Returns a point-in-time snapshot of the server state and connection count.
   *
   * @returns Current server snapshot.
   */
  public getSnapshot(): ServerSnapshot {
    return {
      state: this.state,
      host: this.host,
      port: this.port,
      clientCount: this.wss ? this.wss.clients.size : 0,
      tokenRequired: this.tokenRequired,
      errorMessage: this.errorMessage,
    };
  }

  /**
   * Starts listening on the given host and port. Refuses to start on a
   * non-loopback host unless a non-empty token is supplied.
   *
   * @param host - Interface address to bind (e.g. `127.0.0.1` or `0.0.0.0`).
   * @param port - TCP port to bind (0 selects an ephemeral port).
   * @param token - Shared secret token required when host is non-loopback.
   * @returns Bound port number once listening.
   */
  public async start(host: string, port: number, token = ""): Promise<number> {
    if (this.wss !== null) {
      await this.stop();
    }

    const trimmedHost = host.trim();
    const trimmedToken = token.trim();
    const requiresToken = !isLoopbackHost(trimmedHost);

    this.host = trimmedHost;
    this.port = port;
    this.token = trimmedToken;
    this.tokenRequired = requiresToken;
    this.errorMessage = undefined;

    if (requiresToken && trimmedToken.length === 0) {
      const error = new Error(
        "A shared token is required when listening on a non-loopback address",
      );
      this.errorMessage = error.message;
      this.updateState(ServerState.Error);
      throw error;
    }

    return new Promise<number>((resolveStart, rejectStart) => {
      const server = new WebSocketServer({
        host: trimmedHost,
        port,
        verifyClient: (info, callback) => {
          if (!this.tokenRequired) {
            callback(true);
            return;
          }
          const supplied = extractClientToken(info.req);
          if (tokensMatch(supplied, this.token)) {
            callback(true);
            return;
          }
          callback(false, HTTP_UNAUTHORIZED, "Unauthorized: invalid or missing token");
        },
      });

      let settled = false;

      server.once("listening", () => {
        settled = true;
        const address = server.address();
        if (address && typeof address === "object") {
          this.port = address.port;
        }
        this.wss = server;
        this.updateState(ServerState.Listening);
        resolveStart(this.port);
      });

      server.on("error", (err: Error) => {
        this.errorMessage = err.message;
        this.updateState(ServerState.Error);
        if (!settled) {
          settled = true;
          rejectStart(err);
        }
      });

      server.on("connection", (socket: WebSocket) => {
        this.handleConnection(socket);
      });
    });
  }

  /**
   * Stops the active WebSocket server and closes all connected clients.
   */
  public async stop(): Promise<void> {
    const server = this.wss;
    this.wss = null;

    if (server === null) {
      this.updateState(ServerState.Stopped);
      return;
    }

    for (const client of server.clients) {
      client.terminate();
    }

    await new Promise<void>((resolveClose) => {
      server.close(() => resolveClose());
    });

    this.errorMessage = undefined;
    this.updateState(ServerState.Stopped);
  }

  /**
   * Restarts the server with potentially updated host, port, and token values.
   *
   * @param host - Interface address to bind.
   * @param port - TCP port to bind.
   * @param token - Shared secret token.
   * @returns Bound port number.
   */
  public async restart(host: string, port: number, token = ""): Promise<number> {
    await this.stop();
    return this.start(host, port, token);
  }

  private handleConnection(socket: WebSocket): void {
    this.refreshConnectionState();

    socket.on("message", (raw: RawData) => {
      void this.handleMessage(socket, raw);
    });

    socket.on("close", () => {
      this.refreshConnectionState();
    });

    socket.on("error", () => {
      this.refreshConnectionState();
    });
  }

  private async handleMessage(socket: WebSocket, raw: RawData): Promise<void> {
    const text = typeof raw === "string" ? raw : raw.toString("utf8");
    const parsed = parseMessage(text);

    if (!parsed.ok) {
      this.send(socket, {
        type: MessageType.Error,
        code: ErrorCode.InvalidMessage,
        message: parsed.error,
      });
      return;
    }

    const message = parsed.message;
    if (message.type === MessageType.Ping) {
      this.send(socket, { type: MessageType.Pong });
      return;
    }

    if (message.type === MessageType.SearchElement) {
      if (!this.options.onSearchElement) {
        this.send(socket, {
          type: MessageType.Error,
          code: ErrorCode.InternalError,
          message: "Server does not handle element search fallback",
        });
        return;
      }
      await this.dispatchHandler(socket, () => this.options.onSearchElement!(message));
      return;
    }

    if (message.type === MessageType.SaveComments) {
      if (!this.options.onSaveComments) {
        this.send(socket, {
          type: MessageType.Error,
          code: ErrorCode.InternalError,
          message: "Server does not handle saved comments",
        });
        return;
      }
      await this.dispatchHandler(socket, () => this.options.onSaveComments!(message));
      return;
    }

    if (message.type !== MessageType.Reveal) {
      this.send(socket, {
        type: MessageType.Error,
        code: ErrorCode.InvalidMessage,
        message: `Unsupported client message type: ${message.type}`,
      });
      return;
    }

    await this.dispatchHandler(socket, () => this.options.onReveal(message));
  }

  private async dispatchHandler(
    socket: WebSocket,
    handler: () => Promise<RevealHandlerResult>,
  ): Promise<void> {
    try {
      const outcome = await handler();
      if (outcome.ok) {
        this.send(socket, { type: MessageType.Ack, file: outcome.file });
      } else {
        this.send(socket, {
          type: MessageType.Error,
          code: outcome.code,
          message: outcome.message,
        });
      }
    } catch (err: unknown) {
      const errorText = err instanceof Error ? err.message : "Unknown internal error";
      this.send(socket, {
        type: MessageType.Error,
        code: ErrorCode.InternalError,
        message: errorText,
      });
    }
  }

  private send(socket: WebSocket, payload: ProtocolMessage): void {
    if (socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(payload));
    }
  }

  private refreshConnectionState(): void {
    if (this.wss === null) {
      this.updateState(ServerState.Stopped);
      return;
    }
    const nextState =
      this.wss.clients.size > 0 ? ServerState.Connected : ServerState.Listening;
    this.updateState(nextState);
  }

  private updateState(nextState: ServerState): void {
    this.state = nextState;
    this.options.onStateChange?.(this.getSnapshot());
  }
}
