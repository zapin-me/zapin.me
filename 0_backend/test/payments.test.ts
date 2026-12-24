import assert from "node:assert/strict";
import { once } from "node:events";
import { AddressInfo } from "node:net";
import test from "node:test";
import Phoenix from "phoenix-server-js";
import { WebSocketServer } from "ws";
import { watchPayments } from "../src/services/_payments";

const startPhoenixd = async (port = 0) => {
  const server = new WebSocketServer({
    port,
    host: "127.0.0.1",
    path: "/websocket",
  });
  await once(server, "listening");
  return { server, port: (server.address() as AddressInfo).port };
};

const stopPhoenixd = async (server: WebSocketServer) => {
  server.clients.forEach((client) => client.terminate());
  await new Promise((resolve) => server.close(resolve));
};

test(
  "payments are still received after phoenixd restarts",
  { timeout: 10000 },
  async () => {
    const received: string[] = [];
    let notify = () => {};
    const nextPayment = () =>
      new Promise<void>((resolve) => (notify = resolve));

    const first = await startPhoenixd();
    const phoenix = new Phoenix({
      token: "test",
      host: `http://127.0.0.1:${first.port}`,
    });
    const firstClient = once(first.server, "connection");
    const watcher = watchPayments({
      connect: () => phoenix.websocket(),
      onMessage: (message) => {
        received.push(JSON.parse(message.toString()).paymentHash);
        notify();
      },
      minDelayMs: 20,
      maxDelayMs: 50,
    });

    let second: WebSocketServer | undefined;
    try {
      const [socket] = await firstClient;
      const before = nextPayment();
      socket.send(JSON.stringify({ paymentHash: "before-restart" }));
      await before;

      await stopPhoenixd(first.server);
      // Long enough for several refused reconnection attempts.
      await new Promise((resolve) => setTimeout(resolve, 200));

      second = (await startPhoenixd(first.port)).server;
      const [reconnected] = await once(second, "connection", {
        signal: AbortSignal.timeout(3000),
      });
      const after = nextPayment();
      reconnected.send(JSON.stringify({ paymentHash: "after-restart" }));
      await after;

      assert.deepEqual(received, ["before-restart", "after-restart"]);
      assert.equal(second.clients.size, 1);
    } finally {
      watcher.stop();
      if (second) await stopPhoenixd(second);
    }
  }
);
