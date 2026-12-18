import { ErrorCode, MessageType, type RevealMessage } from "@click-to-code/protocol";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { RevealServer } from "./reveal-server.js";
import { ServerState } from "./server-state.js";

function openClient(port: number): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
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

  it("handles ping, valid reveal, and invalid JSON payloads", async () => {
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

    const client = await openClient(port);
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
    expect(received[0].line).toBe(12);

    const errPromise = nextMessage(client);
    client.send("{broken-json");
    const errPayload = (await errPromise) as { type: string; code: string };
    expect(errPayload.type).toBe(MessageType.Error);
    expect(errPayload.code).toBe(ErrorCode.InvalidMessage);

    client.close();
  });
});
