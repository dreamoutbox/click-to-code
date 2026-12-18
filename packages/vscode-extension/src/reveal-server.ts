import {
  ErrorCode,
  MessageType,
  parseMessage,
  type ProtocolMessage,
  type RevealMessage,
} from "@click-to-code/protocol";
import { WebSocket, WebSocketServer, type RawData } from "ws";
import { ServerState } from "./server-state.js";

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
  errorMessage?: string;
}

/**
 * Options passed when constructing a RevealServer instance.
 */
export interface RevealServerOptions {
  onReveal: (message: RevealMessage) => Promise<RevealHandlerResult>;
  onStateChange?: (snapshot: ServerSnapshot) => void;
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
      errorMessage: this.errorMessage,
    };
  }

  /**
   * Starts listening on the given host and port.
   *
   * @param host - Interface address to bind (e.g. `127.0.0.1`).
   * @param port - TCP port to bind (0 selects an ephemeral port).
   * @returns Bound port number once listening.
   */
  public async start(host: string, port: number): Promise<number> {
    if (this.wss !== null) {
      await this.stop();
    }

    this.host = host;
    this.port = port;
    this.errorMessage = undefined;

    return new Promise<number>((resolveStart, rejectStart) => {
      const server = new WebSocketServer({ host, port });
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
   * Restarts the server with potentially updated host and port values.
   *
   * @param host - Interface address to bind.
   * @param port - TCP port to bind.
   * @returns Bound port number.
   */
  public async restart(host: string, port: number): Promise<number> {
    await this.stop();
    return this.start(host, port);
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

    if (message.type !== MessageType.Reveal) {
      this.send(socket, {
        type: MessageType.Error,
        code: ErrorCode.InvalidMessage,
        message: `Unsupported client message type: ${message.type}`,
      });
      return;
    }

    try {
      const outcome = await this.options.onReveal(message);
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
