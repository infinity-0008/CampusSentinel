import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { api, onSessionExpiry, percent, recordPath } from "../frontend/src/api.ts";
import { mountRecords, routes } from "../backend/src/records.ts";

const adapter = fileURLToPath(new URL("./fixture_gateway.py", import.meta.url));
const summary = (id = "STU0121", subject = "CSE-501") =>
  recordPath(id, "summary", "2026-1", subject);

// Replace only HTTP transport, authenticated identity, audit storage and the ERP.
// The React client, Node handlers, Python dispatcher and tool functions run as shipped.
function connect(t, role, source, options = {}) {
  const audit = [];
  const handlers = new Map();
  const app = { get: (path, ...chain) => handlers.set(path, chain.at(-1)) };
  const database = { collection: () => ({ insertOne: async (row) => audit.push(row) }) };
  mountRecords(app, { db: () => database }, "http://fixture.invalid", "k".repeat(32), () => {});
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (url instanceof URL) {
      assert.equal(init.headers["x-campus-role"], role);
      assert.equal(init.headers["x-campus-session"], "fixture-session");
      assert.equal(init.headers.authorization, undefined);
      const payload = {
        role,
        source,
        ...options,
        operation: url.pathname.split("/").pop(),
        params: JSON.parse(init.body),
      };
      const { body, status } = JSON.parse(
        execFileSync("python3", [adapter], {
          input: JSON.stringify(payload),
          encoding: "utf8",
        }),
      );
      return Response.json(body, { status });
    }
    assert.equal(init.headers.Authorization, "Bearer fixture-token");
    const { pathname, searchParams } = new URL(url, "http://portal.invalid");
    for (const route of routes) {
      const pattern = route.path.replace(/:(\w+)/g, "(?<$1>[^/]+)");
      const match = pathname.match(new RegExp("^/api/v1" + pattern + "$"));
      if (!match) continue;
      const res = {
        locals: { user: { _id: "fixture", institutionId: "INS001", role }, sid: "fixture-session" },
        get: () => "trace-id",
        status(code) {
          this.code = code;
          return this;
        },
        json(body) {
          this.body = body;
        },
      };
      await handlers.get("/api/v1" + route.path)(
        { params: match.groups ?? {}, query: Object.fromEntries(searchParams) },
        res,
      );
      return Response.json(res.body, { status: res.code });
    }
    throw Error("Unregistered route");
  });
  return { audit, get: (path) => api(path, "fixture-token") };
}

test("student sees own verified attendance, no peer or cohort records", async (t) => {
  const { get, audit } = connect(t, "STUDENT", "STU0121");
  const result = await get(summary());
  assert.equal(result.requestId, audit[0].requestId);
  assert.equal(percent(result.data.attendance.data.percentage), "72.5%");
  assert.equal(result.data.fees.data.balancePaise, 0);
  await assert.rejects(get(summary("STU0122")), /Access denied/);
  await assert.rejects(get("students?section_id=CSE-2024-A-5&query=Demo"), /Access denied/);
  assert.deepEqual(
    audit.map((a) => a.status),
    [200, 403, 403],
  );
  assert.doesNotMatch(JSON.stringify(audit), /fixture-token|fixture-session|Demo/);
});

test("teacher sees only assigned courses, including partial records", async (t) => {
  const { get, audit } = connect(t, "TEACHER", "FAC011", { outage: "academics" });
  const result = await get(summary());
  assert.equal(result.data.attendance.data.present, 29);
  assert.equal(result.data.academics.error, "TIMEOUT");
  assert.equal(audit[0].outcome, "partial");
  assert.ok(!("fees" in result.data));
  await assert.rejects(get(summary("STU0121", "CSE-502")), /Access denied/);
  await assert.rejects(get(recordPath("STU0121", "payments", "2026-1", "")), /Access denied/);
});

test("administrator distinguishes missing invoices from unpaid balances", async (t) => {
  const { get } = connect(t, "ADMIN", "ADM001", { missingInvoice: true });
  const { data } = await get("sections/CSE-2024-A-5/pending-fees");
  assert.deepEqual(data.missingInvoices, ["STU0122"]);
  assert.deepEqual(data.matches, [{ studentId: "STU0123", balancePaise: 5000000 }]);
});

test("service configuration failure does not end a valid session", async (t) => {
  const { get, audit } = connect(t, "STUDENT", "STU0121", { misconfigured: true });
  let expired = false;
  t.after(
    onSessionExpiry("fixture-token", () => {
      expired = true;
    }),
  );
  await assert.rejects(get(summary()), /Service unavailable/);
  assert.equal(expired, false);
  assert.equal(audit[0].status, 503);
});

test("only the active session expires on a 401 and errors do not echo response bodies", async (t) => {
  let expired = 0;
  const off = onSessionExpiry("active", () => {
    expired++;
  });
  t.mock.method(
    globalThis,
    "fetch",
    async (url) => new Response("private", { status: url.endsWith("bad") ? 200 : 401 }),
  );
  await assert.rejects(api("auth/me", "old"), /Invalid credentials/);
  assert.equal(expired, 0);
  await assert.rejects(api("auth/me", "active"), /Invalid credentials/);
  off();
  await assert.rejects(api("auth/me", "active"), /Invalid credentials/);
  assert.equal(expired, 1);
  await assert.rejects(api("bad", "active"), /unreadable response/);
});
