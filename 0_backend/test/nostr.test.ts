import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { AddressInfo } from "node:net";
import path from "node:path";
import test from "node:test";
import { WebSocketServer } from "ws";

const publishThrough = (relays: string) =>
  new Promise<{ code: number | null; output: string }>((resolve) => {
    const child = spawn(
      process.execPath,
      [
        "--require",
        "ts-node/register",
        path.join(__dirname, "fixtures", "publish.ts"),
      ],
      {
        cwd: path.join(__dirname, ".."),
        env: { ...process.env, NOSTR_RELAY: relays },
      }
    );
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    child.on("close", (code) => resolve({ code, output }));
  });

const startRelay = async (accept: boolean) => {
  const relay = new WebSocketServer({ port: 0, host: "127.0.0.1" });
  relay.on("connection", (socket) => {
    socket.on("message", (raw) => {
      const [type, event] = JSON.parse(raw.toString());
      if (type !== "EVENT") return;
      socket.send(
        JSON.stringify(["OK", event.id, accept, accept ? "" : "blocked: test"])
      );
    });
  });
  await new Promise((resolve) => relay.once("listening", resolve));
  const { port } = relay.address() as AddressInfo;
  return { relay, url: `ws://127.0.0.1:${port}` };
};

test("an unreachable relay does not take the backend down", async () => {
  const { relay, url } = await startRelay(true);
  await new Promise((resolve) => relay.close(resolve));

  const { code, output } = await publishThrough(url);

  assert.equal(code, 0, output);
  assert.match(output, /ALIVE/);
});

test("a relay that refuses the note does not take the backend down", async () => {
  const { relay, url } = await startRelay(false);
  try {
    const { code, output } = await publishThrough(url);

    assert.equal(code, 0, output);
    assert.match(output, /ALIVE/);
  } finally {
    relay.close();
  }
});

test("a relay that accepts the note returns its id", async () => {
  const { relay, url } = await startRelay(true);
  try {
    const { code, output } = await publishThrough(url);

    assert.equal(code, 0, output);
    assert.match(output, /NOTE=[0-9a-f]{64}/);
  } finally {
    relay.close();
  }
});

test("a malformed relay list yields no note instead of an error", async () => {
  // The payment handler tells the payer about the pin after publishing, so a
  // throw here would leave a paid invoice stuck on "Waiting for payment".
  const { code, output } = await publishThrough("not a url");

  assert.equal(code, 0, output);
  assert.match(output, /NOTE=null/);
});
