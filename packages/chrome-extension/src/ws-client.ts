import {
  ErrorCode,
  MessageType,
  parseMessage,
  type RevealMessage,
  type SaveCommentsMessage,
  type SearchElementMessage,
} from "@click-to-code/protocol";
import { ConnectionState } from "./connection-state.js";

const INITIAL_RECONNECT_DELAY_MS = 1000;
const MAX_RECONNECT_DELAY_MS = 15000;
const RESPONSE_TIMEOUT_MS = 4000;

/**
 * Minimal WebSocket interface used so `VsCodeWsClient` works with both the
 * browser global `WebSocket` and test doubles.
 */
export interface WebSocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: "open", listener: () => void): void;
  addEventListener(type: "close", listener: (event: { code?: number; reason?: string }) => void): void;
  addEventListener(type: "error", listener: () => void): void;
  addEventListener(type: "message", listener: (event: { data: unknown }) => void): void;
}

export type WebSocketFactory = (url: string) => WebSocketLike;

/**
 * Outcome returned when beaming a reveal request to VS Code.
 */
export type SendRevealResult =
  | { ok: true; file?: string }
  | { ok: false; code: ErrorCode; message: string };

/**
 * Client runtime snapshot shared with the Chrome popup UI.
 */
export interface WsClientSnapshot {
  state: ConnectionState;
  url: string;
  lastError?: string;
}

export interface VsCodeWsClientOptions {
  createSocket?: WebSocketFactory;
  onStateChange?: (snapshot: WsClientSnapshot) => void;
  initialReconnectDelayMs?: number;
  maxReconnectDelayMs?: number;
  responseTimeoutMs?: number;
}

const WS_OPEN = 1;

/**
 * Maintains a reconnecting WebSocket connection from the Chrome background
 * service worker to the VS Code extension server.
 */
export class VsCodeWsClient {
  private socket: WebSocketLike | null = null;
  private state: ConnectionState = ConnectionState.Disconnected;
  private url = "";
  private lastError: string | undefined;
  private reconnectDelayMs: number;
  private reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  private shouldReconnect = false;
  private pendingResolvers: Array<{
    resolve: (result: SendRevealResult) => void;
    timer: ReturnType<typeof setTimeout>;
  }> = [];
  private connectWaiters: Array<{
    resolve: (connected: boolean) => void;
    timer: ReturnType<typeof setTimeout>;
  }> = [];

  private readonly createSocket: WebSocketFactory;
  private readonly onStateChange?: (snapshot: WsClientSnapshot) => void;
  private readonly initialReconnectDelayMs: number;
  private readonly maxReconnectDelayMs: number;
  private readonly responseTimeoutMs: number;

  constructor(options: VsCodeWsClientOptions = {}) {
    this.createSocket = options.createSocket ?? ((url) => new WebSocket(url));
    this.onStateChange = options.onStateChange;
    this.initialReconnectDelayMs =
      options.initialReconnectDelayMs ?? INITIAL_RECONNECT_DELAY_MS;
    this.maxReconnectDelayMs = options.maxReconnectDelayMs ?? MAX_RECONNECT_DELAY_MS;
    this.responseTimeoutMs = options.responseTimeoutMs ?? RESPONSE_TIMEOUT_MS;
    this.reconnectDelayMs = this.initialReconnectDelayMs;
  }

  /**
   * Returns a snapshot of the current connection state and endpoint URL.
   *
   * @returns Current WsClientSnapshot.
   */
  public getSnapshot(): WsClientSnapshot {
    return {
      state: this.state,
      url: this.url,
      lastError: this.lastError,
    };
  }

  /**
   * Connects to the target VS Code WebSocket URL, enabling automatic reconnect.
   *
   * @param url - Full `ws://host:port` (with optional `?token=...`).
   */
  public connect(url: string): void {
    this.disconnect();
    this.url = url;
    this.shouldReconnect = true;
    this.reconnectDelayMs = this.initialReconnectDelayMs;
    this.openSocket();
  }

  /**
   * Closes the active WebSocket connection and disables automatic reconnect.
   */
  public disconnect(): void {
    this.shouldReconnect = false;
    this.clearReconnectTimer();
    this.failPending(ErrorCode.InternalError, "Disconnected from VS Code server");
    this.resolveConnectWaiters(false);

    if (this.socket !== null) {
      const active = this.socket;
      this.socket = null;
      try {
        active.close();
      } catch {
        // Ignore close errors on already-closed sockets.
      }
    }

    this.updateState(ConnectionState.Disconnected);
  }

  /**
   * Waits up to `timeoutMs` for the WebSocket to reach the Connected state,
   * initiating a reconnect immediately if no socket is currently open.
   *
   * @param timeoutMs - Maximum time to wait in milliseconds.
   * @returns Promise resolving to true when connected, false on error or timeout.
   */
  public waitUntilConnected(timeoutMs: number): Promise<boolean> {
    if (this.socket && this.socket.readyState === WS_OPEN) {
      return Promise.resolve(true);
    }

    if (this.socket === null && this.url.length > 0) {
      this.shouldReconnect = true;
      this.openSocket();
    }

    if (this.socket === null) {
      return Promise.resolve(false);
    }

    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => {
        this.connectWaiters = this.connectWaiters.filter((entry) => entry.resolve !== resolve);
        resolve(false);
      }, timeoutMs);
      this.connectWaiters.push({ resolve, timer });
    });
  }

  /**
   * Sends a heartbeat ping if currently connected, or triggers a reconnect if
   * the MV3 worker woke up with a closed socket.
   */
  public keepAlive(): void {
    if (this.socket && this.socket.readyState === WS_OPEN) {
      this.socket.send(JSON.stringify({ type: MessageType.Ping }));
      return;
    }
    if (this.shouldReconnect && this.url.length > 0 && this.socket === null) {
      this.openSocket();
    }
  }

  /**
   * Sends a RevealMessage to VS Code and resolves with the server's Ack or Error.
   *
   * @param message - Validated RevealMessage payload.
   * @returns Promise resolving to success or structured error.
   */
  public sendReveal(message: RevealMessage): Promise<SendRevealResult> {
    return this.sendRequest(message);
  }

  /**
   * Sends a SaveCommentsMessage to VS Code and resolves with the server's Ack or Error.
   *
   * @param message - Validated SaveCommentsMessage payload.
   * @returns Promise resolving to success or structured error.
   */
  public sendSaveComments(message: SaveCommentsMessage): Promise<SendRevealResult> {
    return this.sendRequest(message);
  }

  /**
   * Sends a SearchElementMessage fallback request to VS Code.
   *
   * @param message - Validated SearchElementMessage payload.
   * @returns Promise resolving to success or structured error.
   */
  public sendSearchElement(message: SearchElementMessage): Promise<SendRevealResult> {
    return this.sendRequest(message);
  }

  private sendRequest(
    message: RevealMessage | SaveCommentsMessage | SearchElementMessage,
  ): Promise<SendRevealResult> {
    if (!this.socket || this.socket.readyState !== WS_OPEN) {
      return Promise.resolve({
        ok: false,
        code: ErrorCode.InternalError,
        message: "Not connected to VS Code server",
      });
    }

    return new Promise<SendRevealResult>((resolve) => {
      const timer = setTimeout(() => {
        this.pendingResolvers = this.pendingResolvers.filter((entry) => entry.resolve !== resolve);
        resolve({
          ok: false,
          code: ErrorCode.InternalError,
          message: "Timed out waiting for VS Code response",
        });
      }, this.responseTimeoutMs);

      this.pendingResolvers.push({ resolve, timer });
      this.socket?.send(JSON.stringify(message));
    });
  }

  private openSocket(): void {
    if (!this.url) {
      return;
    }
    this.clearReconnectTimer();
    this.updateState(ConnectionState.Connecting);

    let socket: WebSocketLike;
    try {
      socket = this.createSocket(this.url);
    } catch (err: unknown) {
      this.lastError = err instanceof Error ? err.message : "Failed to create WebSocket";
      this.updateState(ConnectionState.Error);
      this.scheduleReconnect();
      return;
    }

    this.socket = socket;

    socket.addEventListener("open", () => {
      if (this.socket !== socket) {
        return;
      }
      this.lastError = undefined;
      this.reconnectDelayMs = this.initialReconnectDelayMs;
      this.updateState(ConnectionState.Connected);
      this.resolveConnectWaiters(true);
    });

    socket.addEventListener("message", (event) => {
      if (this.socket !== socket) {
        return;
      }
      this.handleIncoming(event.data);
    });

    socket.addEventListener("error", () => {
      if (this.socket !== socket) {
        return;
      }
      this.lastError = "Unable to connect to VS Code server (check address and token)";
      this.updateState(ConnectionState.Error);
      this.resolveConnectWaiters(false);
    });

    socket.addEventListener("close", () => {
      if (this.socket !== socket) {
        return;
      }
      this.socket = null;
      this.failPending(ErrorCode.InternalError, "Connection to VS Code closed");
      this.resolveConnectWaiters(false);
      if (this.state !== ConnectionState.Error) {
        this.updateState(ConnectionState.Disconnected);
      }
      if (this.shouldReconnect) {
        this.scheduleReconnect();
      }
    });
  }

  private handleIncoming(rawData: unknown): void {
    const text = typeof rawData === "string" ? rawData : String(rawData);
    const parsed = parseMessage(text);
    if (!parsed.ok) {
      return;
    }

    const message = parsed.message;
    if (message.type === MessageType.Pong) {
      return;
    }

    const pending = this.pendingResolvers.shift();
    if (!pending) {
      return;
    }
    clearTimeout(pending.timer);

    if (message.type === MessageType.Ack) {
      pending.resolve({ ok: true, file: message.file });
      return;
    }

    if (message.type === MessageType.Error) {
      pending.resolve({
        ok: false,
        code: message.code,
        message: message.message,
      });
    }
  }

  private scheduleReconnect(): void {
    this.clearReconnectTimer();
    const delay = this.reconnectDelayMs;
    this.reconnectDelayMs = Math.min(this.reconnectDelayMs * 2, this.maxReconnectDelayMs);
    this.reconnectTimer = setTimeout(() => {
      if (this.shouldReconnect) {
        this.openSocket();
      }
    }, delay);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== undefined) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = undefined;
    }
  }

  private failPending(code: ErrorCode, message: string): void {
    while (this.pendingResolvers.length > 0) {
      const pending = this.pendingResolvers.shift();
      if (pending) {
        clearTimeout(pending.timer);
        pending.resolve({ ok: false, code, message });
      }
    }
  }

  private resolveConnectWaiters(connected: boolean): void {
    while (this.connectWaiters.length > 0) {
      const waiter = this.connectWaiters.shift();
      if (waiter) {
        clearTimeout(waiter.timer);
        waiter.resolve(connected);
      }
    }
  }

  private updateState(nextState: ConnectionState): void {
    this.state = nextState;
    this.onStateChange?.(this.getSnapshot());
  }
}
