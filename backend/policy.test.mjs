import test from "node:test";
import assert from "node:assert/strict";
const { permits, limiter, normalizeLogin, validPassword } =
  await import(process.env.TEST_SOURCE ? "./src/policy.ts" : "./dist/policy.js");

const record = { institutionId: "A", studentId: "s", subjectTeacher: "t",
  coordinator: "c", mentor: "m", hod: "h" };
const access = (role, sourceId, action, institutionId = "A") =>
  permits({role, sourceId, institutionId}, record, action);

test("self only and institution isolation", () => {
  assert.ok(access("STUDENT","s","profile"));
  assert.ok(!access("STUDENT","other","profile"));
  assert.ok(!access("STUDENT","s","editAcademic"));
  assert.ok(!access("ADMIN","a","profile","B"));
  assert.ok(!access("GUARDIAN","s","profile"));
  assert.ok(!access("CASHIER","a","profile"));
});
test("assigned roles, no teacher fee access or ERP payment edits", () => {
  for (const id of ["t","c","m","h"]) {
    assert.ok(access("TEACHER",id,"academic"));
    assert.ok(!access("TEACHER",id,"fees"));
    assert.equal(access("TEACHER",id,"editAcademic"),id==="t");
  }
  assert.ok(!access("TEACHER","other","profile"));
  assert.ok(!access("ADMIN","a","editFees"));
});
test("password limits and login normalization", () => {
  assert.ok(!validPassword("short"));
  assert.ok(validPassword("A long sample credential"));
  assert.ok(!validPassword("अ".repeat(25)));
  assert.equal(normalizeLogin(" 24cse001 "), "24CSE001");
  assert.equal(normalizeLogin({}), "");
  assert.equal(normalizeLogin("../otp"), "");
});
test("limit expires and keys are independent", () => {
  const check = limiter(1, 60);
  assert.ok(check("x",0));
  assert.ok(!check("x",59));
  assert.ok(check("y",59));
  assert.ok(check("x",60));
});
