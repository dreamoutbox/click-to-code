import { ErrorCode, MessageType } from "@click-to-code/protocol";
import { describe, expect, it, vi } from "vitest";
import { ConnectionState } from "./connection-state.js";
import { VsCodeWsClient, type WebSocketLike } from "./ws-client.js";

class FakeSocket implements WebSocketLike {
  public readyState = 0;
  public sent: string[] = [];
  private listeners = new Map<string, Array<(arg?: unknown) => void>>();

  public send(data: string): void {
    this.sent.push(data);
  }

  public close(): void {
    this.readyState = 3;
    this.emit("close", {});
  }

  public addEventListener(type: "open", listener: () => void): void;
  public addEventListener(
    type: "close",
    listener: (event: { code?: number; reason?: string }) => void,
  ): void;
  public addEventListener(type: "error", listener: () => void): void;
  public addEventListener(type: "message", listener: (event: { data: unknown }) => void): void;
  public addEventListener(type: string, listener: (...args: never[]) => void): void {
    const existing = this.listeners.get(type) ?? [];
    existing.push(listener as (arg?: unknown) => void);
    this.listeners.set(type, existing);
  }

  public triggerOpen(): void {
    this.readyState = 1;
    this.emit("open");
  }

  public triggerMessage(payload: unknown): void {
    this.emit("message", { data: JSON.stringify(payload) });
  }

  public triggerClose(): void {
    this.readyState = 3;
    this.emit("close", {});
  }

  private emit(type: string, arg?: unknown): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener(arg);
    }
  }
}

describe("VsCodeWsClient", () => {
  it("connects, sends reveal with origin, and resolves on Ack", async () => {
    const sockets: FakeSocket[] = [];
    const client = new VsCodeWsClient({
      createSocket: () => {
        const socket = new FakeSocket();
        sockets.push(socket);
        return socket;
      },
    });

    client.connect("ws://127.0.0.1:9123");
    expect(client.getSnapshot().state).toBe(ConnectionState.Connecting);

    sockets[0].triggerOpen();
    expect(client.getSnapshot().state).toBe(ConnectionState.Connected);

    const revealPromise = client.sendReveal({
      type: MessageType.Reveal,
      file: "src/App.tsx",
      line: 10,
      origin: "http://localhost:3000",
    });

    expect(sockets[0].sent).toHaveLength(1);
    sockets[0].triggerMessage({ type: MessageType.Ack, file: "/repo/src/App.tsx" });

    expect(await revealPromise).toEqual({
      ok: true,
      file: "/repo/src/App.tsx",
    });
  });

  it("propagates server Error messages", async () => {
    const socket = new FakeSocket();
    const client = new VsCodeWsClient({ createSocket: () => socket });
    client.connect("ws://127.0.0.1:9123");
    socket.triggerOpen();

    const revealPromise = client.sendReveal({
      type: MessageType.Reveal,
      file: "src/Missing.tsx",
      line: 1,
    });

    socket.triggerMessage({
      type: MessageType.Error,
      code: ErrorCode.FileNotFound,
      message: "File not found",
    });

    expect(await revealPromise).toEqual({
      ok: false,
      code: ErrorCode.FileNotFound,
      message: "File not found",
    });
  });

  it("reconnects automatically after unexpected disconnect", () => {
    vi.useFakeTimers();
    const sockets: FakeSocket[] = [];
    const client = new VsCodeWsClient({
      createSocket: () => {
        const socket = new FakeSocket();
        sockets.push(socket);
        return socket;
      },
      initialReconnectDelayMs: 500,
    });

    client.connect("ws://127.0.0.1:9123");
    sockets[0].triggerOpen();
    sockets[0].triggerClose();
    expect(sockets).toHaveLength(1);

    vi.advanceTimersByTime(500);
    expect(sockets).toHaveLength(2);
    client.disconnect();
    vi.useRealTimers();
  });

  it("waits until an in-flight connection opens", async () => {
    const socket = new FakeSocket();
    const client = new VsCodeWsClient({ createSocket: () => socket });
    client.connect("ws://127.0.0.1:9123");

    const waitPromise = client.waitUntilConnected(1000);
    socket.triggerOpen();
    expect(await waitPromise).toBe(true);
  });
});
