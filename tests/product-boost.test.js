import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createFileBoostWorkspace, createProductBoostService, BOOST_INTERVAL, BOOST_BUFFER } from "../lib/product-boost.js";
import { createProductClient } from "../lib/products.js";

function fixture(t, overrides = {}) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "boost-test-"));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const workspace = createFileBoostWorkspace(path.join(folder,"workspace.json"));
  const clock = { at: 1700000000000 };
  const writes = [];
  const client = { details: async (_shop, ids) => ids.map((id) => ({ id })), validate: async () => {}, list: async () => ({}), active: async () => [],
    boost: async (shop, ids) => { writes.push([shop.id,ids]); await new Promise((r) => setTimeout(r,10)); return { success_list: { item_id_list: ids } }; }, ...overrides };
  const options = { workspace, getShops: () => [{ id:"a",source:"api" },{id:"b",source:"api"},{id:"demo",source:"demo"}], client, now: () => clock.at };
  return { service: createProductBoostService(options), recreate: () => createProductBoostService(options), clock, writes, workspace };
}
test("durable per-shop 4 hour reservation prevents concurrent/manual/restart replays", async (t) => {
  const f = fixture(t);
  await f.service.configure({ shopId:"a",enabled:true,itemIds:[1,2] });
  await f.service.configure({ shopId:"b",enabled:true,itemIds:[3] });
  await Promise.all([f.service.runDue(),f.recreate().runDue()]);
  assert.equal(f.writes.length,2);
  assert.equal((await f.service.settings("a")).rule.lastResult.trigger,"automatic");
  await assert.rejects(f.service.run("a",true), /Belum waktunya/);
  await f.service.configure({ shopId:"a",enabled:false,itemIds:[1] });
  await f.service.configure({ shopId:"a",enabled:true,itemIds:[5] });
  assert.equal((await f.service.settings("a")).rule.nextRunAt,f.clock.at+BOOST_INTERVAL);
  f.clock.at += BOOST_INTERVAL-1;
  assert.equal((await f.recreate().runDue()).processed,0);
  f.clock.at++;
  await f.recreate().runDue(); assert.equal(f.writes.length,4);
});
test("timeout is reserved for four hours, partial and cooldown results stay truthful", async (t) => {
  const f = fixture(t,{boost: async () => { throw new Error("timeout after send"); }});
  await f.service.configure({shopId:"a",enabled:true,itemIds:[1]});
  assert.equal((await f.service.run("a")).status,"error");
  assert.equal((await f.service.run("a")).skipped,true);
  const waiting = fixture(t,{active: async () => [{id:9,seconds:100}]});
  await waiting.service.configure({shopId:"a",enabled:true,itemIds:[1]});
  assert.equal((await waiting.service.run("a")).status,"waiting"); assert.equal(waiting.writes.length,0);
  const partial = fixture(t,{boost: async () => ({success_list:{item_id_list:[1]},failure_list:[{item_id:2,failed_reason:"not allowed"}]})});
  await partial.service.configure({shopId:"a",enabled:true,itemIds:[1,2]});
  const result = await partial.service.run("a"); assert.equal(result.status,"partial"); assert.deepEqual(result.success,[1]); assert.equal(result.failed[0].reason,"not allowed");
});
test("invalid scope, oversized selections and unavailable scheduler cannot enable writes", async (t) => {
  const f = fixture(t);
  for (const shopId of ["unknown","demo"]) await assert.rejects(f.service.configure({shopId,enabled:true,itemIds:[1]}),/toko API/);
  for (const itemIds of [[],[1,1],[1,2,3,4,5,6],[-1],["1"]]) await assert.rejects(f.service.configure({shopId:"a",enabled:true,itemIds}));
  const service = createProductBoostService({workspace:f.workspace,getShops:()=>[{id:"a",source:"api"}],client:{},scheduler:()=>({ready:false,message:"not configured"})});
  await assert.rejects(service.configure({shopId:"a",enabled:true,itemIds:[1]}),/not configured/);
  await service.configure({shopId:"a",enabled:false,itemIds:[]});
  assert.equal(f.writes.length,0);
});
test("a committed in-flight reservation survives process interruption", async (t) => {
  const f = fixture(t);
  await f.workspace((storage) => storage.save({rules:{a:{enabled:true,itemIds:[1],runId:"crashed",lastAttemptAt:f.clock.at,nextRunAt:f.clock.at+BOOST_INTERVAL}}}));
  assert.equal((await f.recreate().runDue()).processed,0); assert.equal(f.writes.length,0);
});
test("official product schemas, ownership, pagination and no-retry write transport", async () => {
  const calls=[];
  const client = createProductClient(async (shop,method,endpoint,params,attempt) => {
    calls.push({shop,method,endpoint,params,attempt});
    if (endpoint.endsWith("get_item_list")) return {item:[{item_id:1}],total_count:51,has_next_page:true,next_offset:50};
    if (endpoint.endsWith("get_item_base_info")) return {item_list:[{item_id:1,item_name:"A",item_status:"NORMAL",price_info:[{currency:"IDR",current_price:10}],stock_info_v2:{summary_info:{total_available_stock:4}}}]};
    if (endpoint.endsWith("get_item_extra_info")) return {item_list:[{item_id:1,sale:0,views:12,rating_star:4.5}]};
    if (endpoint.endsWith("get_boosted_list")) return {item_list:[{item_id:1,cool_down_second:100}]};
    return {success_list:{item_id_list:[1]}};
  });
  const shop={id:"a",shopId:42};
  const page=await client.list(shop); assert.equal(page.nextOffset,50); assert.equal(page.items[0].stock,4); assert.equal(page.items[0].sold,0); assert.equal(page.items[0].views,12); assert.equal(page.items[0].rating,4.5);
  await assert.rejects(client.validate(shop,[2]),/milik toko/);
  assert.deepEqual(await client.active(shop),[{id:1,seconds:100}]);
  await client.boost(shop,[1]); assert.equal(calls.at(-1).attempt,Infinity); assert.equal(calls.at(-1).method,"POST");
});
test("missing sales never becomes zero and does not hide a readable product catalog", async () => {
  const client = createProductClient(async (_shop,_method,endpoint) => {
    if (endpoint.endsWith("get_item_list")) return {item:[{item_id:1}],has_next_page:false,total_count:1};
    if (endpoint.endsWith("get_item_extra_info")) throw new Error("No sales permission");
    return {item_list:[{item_id:1,item_name:"A",item_status:"NORMAL"}]};
  });
  const result = await client.list({id:"a"});
  assert.equal(result.items[0].sold,null); assert.equal(result.items[0].views,null); assert.match(result.items[0].salesWarning,/permission/);
});
test("zero stock holds execution and short worker budgets leave unclaimed jobs due", async (t) => {
  const client = createProductClient(async () => ({item_list:[{item_id:1,item_status:"NORMAL",stock_info_v2:{summary_info:{total_available_stock:0}}}]}));
  await assert.rejects(client.validate({id:"a"},[1]),/stoknya habis/);
  const f = fixture(t); await f.service.configure({shopId:"a",enabled:true,itemIds:[1]});
  assert.equal((await f.service.runDue({deadline:f.clock.at+1000})).processed,0);
  assert.equal((await f.service.settings("a")).rule.lastAttemptAt,null);
  assert.equal(f.writes.length,0);
});
test("manual boost history is distinguished from scheduled execution",async(t)=>{
  const f=fixture(t);await f.service.configure({shopId:"a",enabled:false,itemIds:[1]});
  const result=await f.service.run("a",true);assert.equal(result.trigger,"manual");
  assert.equal((await f.service.settings("a")).rule.history[0].trigger,"manual");
});
test("minute ticks never boost inside Shopee's 240 minute window when request latency varies", async (t) => {
  const latencies = [30000,400,2500,300,45000,200];
  const accepted = [];
  const f = fixture(t,{boost: async (_shop,ids) => {
    f.clock.at += latencies[accepted.length % latencies.length];
    if (accepted.length && f.clock.at - accepted.at(-1) < 240*60000) throw new Error("do not bump same product under 240min");
    accepted.push(f.clock.at);
    return {success_list:{item_id_list:ids}};
  }});
  await f.service.configure({shopId:"a",enabled:true,itemIds:[1]});
  const start = f.clock.at;
  for (let minute=0; minute<=48*60; minute++) { f.clock.at = Math.max(f.clock.at,start+minute*60000); await f.service.runDue(); }
  const { history } = (await f.service.settings("a")).rule;
  assert.deepEqual(history.filter((item) => item.status !== "success"),[]);
  assert.equal(accepted.length,12);
});
test("external cooldown is retried only after the safety buffer", async (t) => {
  const f = fixture(t,{active: async () => [{id:9,seconds:100}]});
  await f.service.configure({shopId:"a",enabled:true,itemIds:[1]});
  await f.service.run("a");
  assert.equal((await f.service.settings("a")).rule.nextRunAt,f.clock.at+100000+BOOST_BUFFER);
});
