import test from "node:test";
import assert from "node:assert/strict";
import { availableCourses } from "../backend/src/scope.ts";
import { api, recordPath, percent, money } from "../frontend/src/api.ts";

const sections = [
  { _id: "A", coordinatorId: "c", batchId: "x" },
  { _id: "B", coordinatorId: "d", batchId: "y" },
];
const offerings = [
  { _id: "1", sectionId: "A", subjectId: "Math" },
  { _id: "2", sectionId: "A", subjectId: "CS" },
  { _id: "3", sectionId: "B", subjectId: "CS" },
];
const scope = (role, sourceId, ids = [], batches = [], enrolled) =>
  availableCourses({ role, sourceId }, sections, offerings, ids, batches, enrolled);
const a = { sectionId: "A", subjects: ["CS", "Math"] };
const b = { sectionId: "B", subjects: ["CS"] };

test("student workspace requires own enrollment", () => {
  assert.deepEqual(scope("STUDENT", "s", [], [], "A"), [a]);
  assert.deepEqual(scope("STUDENT", "s"), []);
  assert.deepEqual(scope("OTHER", "c"), []);
});
test("staff scope combines assignments and department or section responsibility", () => {
  assert.deepEqual(scope("TEACHER", "t", ["1"]), [{ sectionId: "A", subjects: ["Math"] }]);
  assert.deepEqual(scope("TEACHER", "t"), []);
  assert.deepEqual(scope("TEACHER", "c", ["3"]), [a, b]);
  assert.deepEqual(scope("TEACHER", "h", [], ["y"]), [b]);
  assert.deepEqual(scope("ADMIN", "admin"), [a, b]);
});
test("financial queries omit subject and null values stay distinct from zero", () => {
  assert.equal(
    recordPath("STU1", "payments", "2026-1", "CS"),
    "students/STU1/payments?term_id=2026-1",
  );
  assert.equal(
    recordPath("STU1", "summary", "2026-1", "CS"),
    "students/STU1/summary?term_id=2026-1&subject_id=CS",
  );
  assert.equal(percent(null), "Pending");
  assert.equal(percent(0), "0%");
  assert.equal(money(1250), "₹12.50");
  assert.equal(money(null), "Pending");
});
test("authenticated requests support 204 and access denial", async (t) => {
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    assert.equal(opts.headers.Authorization, "Bearer demo");
    assert.equal(opts.cache, "no-store");
    return new Response(null, { status: url.endsWith("/logout") ? 204 : 403 });
  });
  assert.equal(await api("auth/logout", "demo", {}), undefined);
  await assert.rejects(api("students", "demo"), /Access denied/);
});
