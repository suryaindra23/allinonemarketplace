import test from "node:test";
import assert from "node:assert/strict";
import { installProductScheduler } from "../lib/product-scheduler.js";

const options = {partnerId:2056994,environment:"live",secret:"worker-private-".repeat(4),origin:"https://dashboard.example.test"};
function database({ existing = false, denied = false, cronDenied = false } = {}) {
  const queries=[]; let released=false;
  const client={ async query(sql,params=[]) {
    queries.push({sql,params});
    if (denied && sql.includes("CREATE EXTENSION")) throw Object.assign(new Error("private SQL failure"),{code:"42501"});
    if (cronDenied && sql.includes("SELECT cron.schedule")) throw Object.assign(new Error("permission denied for schema cron"),{code:"42501"});
    if (sql.includes("SELECT id FROM vault.secrets")) return {rows:existing?[{id:"00000000-0000-0000-0000-000000000001"}]:[]};
    if (sql.includes("cron.schedule")) return {rows:[{jobid:8}]};
    return {rows:[]};
  },release(){released=true;}};
  return {pool:{connect:async()=>client},queries,get released(){return released;}};
}
test("Supabase schedule uses a scoped Vault reference and stable name for idempotent repair",async()=>{
  for (const existing of [false,true]) {
    const db=database({existing});
    const result=await installProductScheduler(db.pool,options);
    const schedule=db.queries.find(q=>q.sql.includes("cron.schedule"));
    assert.equal(schedule.params[0],"marketplace-product-boost-2056994-live");
    assert.equal(schedule.params[1],"* * * * *");
    assert.match(schedule.params[2],/vault.decrypted_secrets/);
    assert.match(schedule.params[2],/X-Product-Scheduler/);
    assert.ok(!schedule.params[2].includes(options.secret));
    assert.ok(!JSON.stringify(result).includes(options.secret));
    assert.ok(db.queries.some(q=>q.sql.includes(existing?"vault.update_secret":"vault.create_secret")));
    assert.equal(db.queries.at(-1).sql,"COMMIT"); assert.equal(db.released,true);
  }
});
test("failed provisioning rolls back and does not return private database errors",async()=>{
  const db=database({denied:true});
  await assert.rejects(installProductScheduler(db.pool,options),error=>error.status===503 && !error.message.includes("private SQL failure"));
  assert.equal(db.queries.at(-1).sql,"ROLLBACK"); assert.equal(db.released,true);
  assert.ok(!db.queries.some(q=>q.sql.includes("vault.create_secret")));
});
test("incomplete credentials and unsafe origins cannot provision a schedule",async()=>{
  for(const change of [{origin:"http://dashboard.example.test"},{origin:"https://user:password@example.test"},{origin:"https://dashboard.example.test/path"},{secret:"short"},{environment:"other"}]) {
    const db=database();await assert.rejects(installProductScheduler(db.pool,{...options,...change}));assert.equal(db.queries.length,0);
  }
});
test("restricted app roles prepare encrypted credentials and return safe admin-only registration SQL",async()=>{
  const db=database({cronDenied:true});const result=await installProductScheduler(db.pool,options);
  assert.equal(result.requiresAdmin,true);assert.match(result.adminSql,/cron.alter_job/);assert.match(result.adminSql,/vault.decrypted_secrets/);
  assert.ok(!JSON.stringify(result).includes(options.secret));
  const vault=db.queries.findIndex(q=>q.sql.includes("vault.create_secret"));
  assert.equal(db.queries[vault+1].sql,"COMMIT");assert.equal(db.queries.at(-1).sql,"ROLLBACK");assert.equal(db.released,true);
});
