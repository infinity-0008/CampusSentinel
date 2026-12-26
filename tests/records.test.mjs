import assert from "node:assert/strict";
import test from "node:test";
import { routes, inputs, specification, read, mountRecords } from "../backend/src/records.ts";
const key = "a".repeat(32);
const role = {sid:"session-id",role:"TEACHER"};
const find = name => routes.find(r=>r.operation===name);

test("12 distinct paths with bearer authentication", () => {
  const spec=specification();
  assert.equal(Object.keys(spec.paths).length,12);
  assert.deepEqual(spec.security,[{bearer:[]}]);
  assert.equal(new Set(routes.map(r=>r.operation)).size,12);
});
test("threshold and validation", () => {
  const route=find("low-attendance");
  const path={section_id:"sec"};
  const q={subject_id:"CS"};
  assert.equal(inputs(route,path,q).threshold,75);
  for (const threshold of ["101","-1",["50"],"3.1"]) {
    assert.equal(inputs(route,path,{...q,threshold}),null);
  }
  assert.equal(inputs(route,path,{...q,role:"ADMIN"}),null);
  assert.equal(inputs(route,path,{}),null);
});
test("trusted headers and no browser token passthrough", async () => {
  let options;
  const response=await read("http://gateway",key,role,"attendance",{student_id:"s"},async (url,opts)=>{
    options=opts;
    assert.equal(url.pathname,"/internal/records/attendance");
    return Response.json({success:true,data:{percentage:80}});
  });
  assert.equal(response.status,200);
  assert.equal(options.headers["x-campus-session"],"session-id");
  assert.equal(options.headers["x-campus-role"],"TEACHER");
  assert.equal(options.headers.authorization,undefined);
});
test("safe errors",async()=>{
  for (const [request,status] of [
    [async()=>Response.json({error:"private"},{status:403}),403],
    [async()=>new Response("private"),503],
    [async()=>{throw new DOMException("private","TimeoutError")},504]
  ]) {
    const r=await read("http://gateway",key,role,"summary",{},request);
    assert.equal(r.status,status);
    assert.ok(!JSON.stringify(r).includes("private"));
  }
});
test("authenticated request audit omits sensitive content and fails closed",async t=>{
  const handlers={}, audits=[];
  const app={get:(path,...fns)=>{handlers[path]=fns}};
  const auth=()=>{};
  const collection={insertOne:async record=>audits.push(record)};
  const db={collection:()=>collection};
  mountRecords(app,{db:()=>db},"http://gateway",key,auth);
  const [guard,handler]=handlers["/api/v1/students"];
  assert.equal(guard,auth);
  const res={locals:{user:{_id:"actor",institutionId:"college",role:"ADMIN"},sid:"private_session"},
    get:()=>"request",status(n){this.code=n;return this},json(b){this.body=b}};
  const req={params:{},query:{section_id:"sec",query:"private_name"}};
  const old=globalThis.fetch;
  t.after(()=>{globalThis.fetch=old});
  globalThis.fetch=async()=>Response.json({success:true,data:{name:"private_name"}});
  await handler(req,res);
  assert.equal(res.code,200);
  assert.equal(audits[0].outcome,"ok");
  assert.ok(!JSON.stringify(audits).includes("private"));
  globalThis.fetch=async()=>Response.json({error:"FORBIDDEN"},{status:403});
  await handler(req,res);
  assert.equal(audits[1].outcome,"FORBIDDEN");
  globalThis.fetch=async()=>Response.json({success:true,data:{name:"private_name"}});
  collection.insertOne=async()=>{throw Error()};
  await handler(req,res);
  assert.equal(res.body.error,"AUDIT_UNAVAILABLE");
});
