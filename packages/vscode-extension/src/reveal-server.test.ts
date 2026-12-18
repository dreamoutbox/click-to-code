import { ErrorCode, MessageType, type RevealMessage } from "@click-to-code/protocol";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { RevealServer } from "./reveal-server.js";
import { ServerState } from "./server-state.js";

function openClient(url: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.once("open", () => resolve(ws));
    ws.once("error", reject);
  });
}

function nextMessage(ws: WebSocket): Promise<unknown> {
  return new Promise((resolve, reject) => {
    ws.once("message", (data) => {
      try {
        resolve(JSON.parse(data.toString("utf8")));
      } catch (err) {
        reject(err);
      }
    });
    ws.once("error", reject);
  });
}

describe("RevealServer", () => {
  const servers: RevealServer[] = [];

  afterEach(async () => {
    while (servers.length > 0) {
      const server = servers.pop();
      if (server) {
        await server.stop();
      }
    }
  });

  it("handles ping, valid reveal, and invalid JSON payloads on loopback", async () => {
    const received: RevealMessage[] = [];
    const server = new RevealServer({
      onReveal: async (message) => {
        received.push(message);
        return { ok: true, file: message.file };
      },
    });
    servers.push(server);

    const port = await server.start("127.0.0.1", 0);
    expect(server.getSnapshot().state).toBe(ServerState.Listening);
    expect(server.getSnapshot().tokenRequired).toBe(false);

    const client = await openClient(`ws://127.0.0.1:${port}`);
    expect(server.getSnapshot().state).toBe(ServerState.Connected);
    expect(server.getSnapshot().clientCount).toBe(1);

    const pongPromise = nextMessage(client);
    client.send(JSON.stringify({ type: MessageType.Ping }));
    expect(await pongPromise).toEqual({ type: MessageType.Pong });

    const ackPromise = nextMessage(client);
    client.send(
      JSON.stringify({
        type: MessageType.Reveal,
        file: "src/App.tsx",
        line: 12,
        column: 4,
      }),
    );
    expect(await ackPromise).toEqual({
      type: MessageType.Ack,
      file: "src/App.tsx",
    });
    expect(received).toHaveLength(1);

    const errPromise = nextMessage(client);
    client.send("{broken-json");
    const errPayload = (await errPromise) as { type: string; code: string };
    expect(errPayload.type).toBe(MessageType.Error);
    expect(errPayload.code).toBe(ErrorCode.InvalidMessage);

    client.close();
  });

  it("refuses to bind 0.0.0.0 without a shared token", async () => {
    const server = new RevealServer({
      onReveal: async (message) => ({ ok: true, file: message.file }),
    });
    servers.push(server);

    await expect(server.start("0.0.0.0", 0, "")).rejects.toThrow(/token/i);
    expect(server.getSnapshot().state).toBe(ServerState.Error);
  });

  it("rejects unauthorized clients and accepts valid tokens on 0.0.0.0", async () => {
    const secret = "test-shared-secret-token";
    const server = new RevealServer({
      onReveal: async (message) => ({ ok: true, file: message.file }),
    });
    servers.push(server);

    const port = await server.start("0.0.0.0", 0, secret);
    expect(server.getSnapshot().tokenRequired).toBe(true);

    await expect(openClient(`ws://127.0.0.1:${port}`)).rejects.toThrow(/401/);
    await expect(openClient(`ws://127.0.0.1:${port}?token=wrong`)).rejects.toThrow(/401/);

    const client = await openClient(`ws://127.0.0.1:${port}?token=${secret}`);
    const pongPromise = nextMessage(client);
    client.send(JSON.stringify({ type: MessageType.Ping }));
    expect(await pongPromise).toEqual({ type: MessageType.Pong });
    client.close();
  });

  it("dispatches saveComments payloads and returns Ack", async () => {
    let receivedCount = 0;
    const server = new RevealServer({
      onReveal: async (message) => ({ ok: true, file: message.file }),
      onSaveComments: async (message) => {
        receivedCount = message.comments.length;
        return { ok: true, file: `${receivedCount} comments` };
      },
    });
    servers.push(server);

    const port = await server.start("127.0.0.1", 0);
    const client = await openClient(`ws://127.0.0.1:${port}`);

    const ackPromise = nextMessage(client);
    client.send(
      JSON.stringify({
        type: MessageType.SaveComments,
        origin: "http://localhost:3000",
        comments: [
          {
            id: "c1",
            text: "Fix alignment",
            locations: [{ file: "src/App.tsx", line: 5, endLine: 8 }],
          },
        ],
      }),
    );

    expect(await ackPromise).toEqual({
      type: MessageType.Ack,
      file: "1 comments",
    });
    expect(receivedCount).toBe(1);
    client.close();
  });
});
