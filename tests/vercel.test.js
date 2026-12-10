import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { passwordHash } from "../lib/auth.js";

test("Vercel handler includes login assets, accepts parsed bodies and blocks temporary storage writes", async (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "marketplace-vercel-"));
  const script = `
    import http from 'node:http';
    import handler from './api/index.js';
    const server = http.createServer(async (req,res) => {
      if (req.method === 'POST' && req.headers['content-type'] === 'application/json') {
        let raw=''; for await(const chunk of req) raw += chunk;
        req.body=JSON.parse(raw);
      }
      await handler(req,res);
    });
    server.listen(0,'127.0.0.1',()=>console.log('http://localhost:'+server.address().port));
  `;
  const child = spawn(process.execPath, ["--input-type=module", "-e", script], {
    cwd: new URL("..", import.meta.url),
    env: { ...process.env, VERCEL: "1", NODE_ENV: "production", DEMO: "true", MCPSHOPEE_DIR: temp, DASHBOARD_DATA_DIR: temp,
      DASHBOARD_ADMIN_EMAIL: "qa@example.test", DASHBOARD_PASSWORD_HASH: await passwordHash("Test hosted passphrase"), DASHBOARD_SESSION_SECRET: "s".repeat(64) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  t.after(async () => {
    child.kill();
    if (child.exitCode === null) await once(child, "exit");
    fs.rmSync(temp, { recursive: true, force: true });
  });
  const base = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Vercel handler did not start")), 10_000);
    child.stdout.on("data", (data) => { const match = String(data).match(/http:\/\/localhost:\d+/); if (match) { clearTimeout(timeout); resolve(match[0]); } });
    child.on("error", reject);
  });
  let cookie = "";
  let csrf = "";
  const request = (route, options = {}) => fetch(base + route, { redirect: "manual", ...options, headers: { Cookie: cookie, Origin: base.replace("http:", "https:"), "Content-Type": "application/json", "X-CSRF-Token": csrf } });
  assert.equal((await request("/")).status, 302);
  const login = await request("/login");
  assert.equal(login.status, 200);
  assert.match(await login.text(), /Masuk ke ruang kerja/);
  for (const asset of ["/styles.css", "/theme.js", "/login.js"]) assert.equal((await request(asset)).status, 200);
  const callback = await request("/auth/callback?code=sample&shop_id=1&state=" + "a".repeat(48));
  assert.equal(callback.status, 200);
  assert.equal(callback.headers.get("referrer-policy"), "no-referrer");
  assert.match(await callback.text(), /Selesaikan di dashboard lokal/);
  assert.equal((await request("/callback.js")).status, 200);
  assert.equal((await request("/api/status")).status, 401);
  assert.equal((await request("/api/cron/product-boost", {method:"POST",body:"{}"})).status, 401);
  const response = await request("/api/login", { method: "POST", body: JSON.stringify({ email: "qa@example.test", password: "Test hosted passphrase" }) });
  assert.equal(response.status, 200);
  cookie = response.headers.get("set-cookie").split(";")[0];
  csrf = (await response.json()).csrf;
  assert.equal((await request("/")).status, 200);
  const status = await (await request("/api/status")).json();
  assert.equal(status.storageWritable, false);
  assert.equal(status.demo, true);
  const products = await (await request("/api/products/settings")).json();
  assert.equal(products.scheduler.ready,false);
  assert.equal((await request("/api/products/scheduler/repair",{method:"POST",body:"{}"})).status,503);
  assert.deepEqual(products.shops,[]);
  assert.equal((await request("/api/products/boost",{method:"POST",body:JSON.stringify({shopId:"demo"})})).status,404);
  assert.equal((await request("/api/auth/url")).status, 503);
  for (const route of ["/api/imports/upload", "/api/imports/delete", "/api/shops/rename", "/api/auth/connect"]) assert.equal((await request(route, { method: "POST", body: "{}" })).status, 503);
  assert.equal((await request("/api/report.xlsx")).status, 200);
});
