import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { passwordHash } from "../lib/auth.js";

test("brand callback stores multiple encrypted principals and sales uses principal APIs", async (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "brand-hosted-test-"));
  const script = `
    import http from 'node:http';
    globalThis.fetch = async (url, options) => {
      const p = new URL(url).pathname, body = JSON.parse(options.body);
      if (p === '/api/v2/auth/token/get') {
        if ('shop_id' in body) throw new Error('Exchange must not send shop_id');
        return Response.json({access_token:'secret-access',refresh_token:'secret-refresh',expire_in:14400,principal_id_list:[42,43]});
      }
      if (p === '/api/v2/principal/get_principal_sales_performance_detail') {
        if (!new URL(url).searchParams.get('principal_id') || body.timezone !== 'GMT+7' || body.granularity !== 'customize') throw new Error('Invalid principal request');
        return Response.json({response:{summary:[{currency:'IDR',sales:1000,orders:2,units_sold:3}],details:[{region:'ID',currency:'IDR',sales:1000,orders:2,units_sold:3}]}});
      }
      throw new Error('Unexpected endpoint');
    };
    const {default:handler}=await import('./api/index.js');
    http.createServer(handler).listen(0,'127.0.0.1',function(){console.log('http://localhost:'+this.address().port)});
  `;
  const child = spawn(process.execPath, ["--input-type=module", "-e", script], { cwd: new URL("..", import.meta.url),
    env: { ...process.env, SHOPEE_APP_TYPE: "brand_portal", SHOPEE_PARTNER_ID: "123", SHOPEE_PARTNER_KEY: "test-key", SHOPEE_REDIRECT_URL: "https://dashboard.example.test/auth/callback", SHOPEE_HOST: "https://partner.shopeemobile.com",
      DATABASE_URL: "", POSTGRES_URL: "", VERCEL: "", NODE_ENV: "production", DEMO: "false", MCPSHOPEE_DIR: temp, DASHBOARD_DATA_DIR: temp,
      DASHBOARD_ADMIN_EMAIL: "qa@example.test", DASHBOARD_PASSWORD_HASH: await passwordHash("Test hosted passphrase"), DASHBOARD_SESSION_SECRET: "s".repeat(64), SHOPEE_TOKEN_ENCRYPTION_KEY: "k".repeat(64) }, stdio: ["ignore", "pipe", "pipe"] });
  t.after(async () => { child.kill(); if (child.exitCode === null) await once(child, "exit"); fs.rmSync(temp, { recursive: true, force: true }); });
  const base = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Brand test server did not start")), 10000);
    child.stdout.on("data", (data) => { const match = String(data).match(/http:\/\/localhost:\d+/); if (match) { clearTimeout(timeout); resolve(match[0]); } });
    child.on("error", reject);
  });
  let cookie = "", csrf = "";
  const request = (route, options = {}) => fetch(base + route, { redirect: "manual", ...options, headers: { Cookie: cookie, Origin: base.replace("http:", "https:"), "Content-Type": "application/json", "X-CSRF-Token": csrf } });
  const login = await request("/api/login", { method: "POST", body: JSON.stringify({ email: "qa@example.test", password: "Test hosted passphrase" }) });
  assert.equal(login.status, 200); cookie = login.headers.get("set-cookie").split(";")[0]; csrf = (await login.json()).csrf;
  assert.match(await (await request("/")).text(), /Analisis penjualan brand/);
  assert.equal(new URL((await (await request("/api/auth/url")).json()).url).searchParams.get("auth_type"), "principal");
  assert.equal((await request("/auth/callback?code=test&state=wrong")).status, 403);
  const connected = await request("/auth/callback?code=test&state=" + csrf);
  assert.equal(connected.status, 302); assert.equal(connected.headers.get("location"), "/?connected=1#connections");
  const status = await (await request("/api/status")).json();
  assert.equal(status.appType, "brand_portal"); assert.equal(status.demo, false); assert.equal(status.principals.length, 2); assert.equal(status.shops.length, 0);
  assert.ok(!JSON.stringify(status).includes("secret-access"));
  const stored = fs.readFileSync(path.join(temp, "brandportal/123-live.json"), "utf8");
  assert.ok(!stored.includes("secret-access")); assert.ok(!stored.includes("secret-refresh"));
  const sales = await (await request("/api/brand/sales?principalId=42&days=7")).json();
  assert.equal(sales.current.summary[0].sales, 1000); assert.equal(sales.previous.summary[0].orders, 2);
  assert.equal((await request("/api/brand/sales?principalId=999")).status, 404);
  assert.equal((await request("/api/sales")).status, 409);
  assert.equal((await request("/api/auth/connect", { method: "POST", body: "{}" })).status, 409);
});
