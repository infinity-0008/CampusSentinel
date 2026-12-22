import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createApp } from "./dist/app.js";

for (const [name, probe, expected] of [
  ["ready", async () => Response.json({ status: "ok" }), 200],
  ["unavailable", async () => new Response("private details", { status: 503 }), 503],
  ["malformed", async () => new Response("invalid"), 503],
  ["offline", async () => { throw Error("private details"); }, 503]
]) {
  test(name, async t => {
    const server = createApp("http://gateway:8000", probe).listen(0, "127.0.0.1");
    t.after(() => server.close());
    await once(server, "listening");
    const base = "http://127.0.0.1:" + server.address().port + "/api/v1/";
    assert.equal((await fetch(base + "health")).status, 200);
    const response = await fetch(base + "ready");
    assert.equal(response.status, expected);
    assert.ok(response.headers.get("x-request-id"));
    assert.deepEqual(await response.json(), { status: expected === 200 ? "ok" : "unavailable" });
  });
}
