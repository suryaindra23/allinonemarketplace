import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createAuth, passwordHash } from "../lib/auth.js";

test("login protects dashboard, reports and writes; logout revokes the local session", async (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "marketplace-test-"));
  const child = spawn(process.execPath, ["server.js"], {
    cwd: new URL("..", import.meta.url),
    env: { ...process.env, DASHBOARD_PORT: "0", DASHBOARD_DATA_DIR: temp, MCPSHOPEE_DIR: path.join(temp, "mcp"), NODE_ENV: "test", VERCEL: "", DASHBOARD_ADMIN_EMAIL: "", DASHBOARD_PASSWORD_HASH: "", DASHBOARD_SESSION_SECRET: "", DASHBOARD_AUTH_FILE: path.join(temp, "auth.json") },
    stdio: ["ignore", "pipe", "pipe"],
  });
  t.after(async () => {
    child.kill();
    if (child.exitCode === null) await once(child, "exit");
    fs.rmSync(temp, { recursive: true, force: true });
  });
  const base = await new Promise((resolve, reject) => {
    let output = "";
    const timeout = setTimeout(() => reject(new Error("Server did not start")), 10_000);
    child.stdout.on("data", (chunk) => {
      output += chunk;
      const match = output.match(/http:\/\/localhost:\d+/);
      if (match) { clearTimeout(timeout); resolve(match[0]); }
    });
    child.on("error", reject);
  });
  let cookie = "";
  let csrf = "";
  const request = (url, options = {}) => fetch(base + url, { redirect: "manual", ...options, headers: { Origin: base, Cookie: cookie, "Content-Type": "application/json", "X-CSRF-Token": csrf, ...options.headers } });
  const post = (url, body, options) => request(url, { method: "POST", body: JSON.stringify(body), ...options });
  assert.equal((await request("/")).status, 302);
  assert.equal((await request("/index.html")).status, 302);
  for (const endpoint of ["/api/status", "/api/sales", "/api/report", "/api/report.xlsx", "/api/imports", "/api/affiliates", "/api/affiliates/export", "/api/ads/review", "/api/products", "/api/products/settings", "/api/products/selected"]) assert.equal((await request(endpoint)).status, 401);
  assert.equal((await post("/api/cron/product-boost", {})).status, 401);
  assert.equal((await post("/api/products/scheduler/repair", {})).status, 401);
  assert.equal((await request("/login")).status, 200);
  assert.equal((await (await request("/api/session")).json()).needsSetup, true);
  assert.equal((await post("/api/setup", { email: "admin@example.test", password: "short", confirmPassword: "short" })).status, 400);
  assert.equal((await post("/api/setup", {}, { headers: { Origin: "https://foreign.example" } })).status, 403);
  const credentials = { email: "admin@example.test", password: "A long test passphrase", confirmPassword: "A long test passphrase" };
  const response = await post("/api/setup", credentials);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("set-cookie"), /HttpOnly; SameSite=Lax/);
  cookie = response.headers.get("set-cookie").split(";")[0];
  csrf = (await response.json()).csrf;
  assert.equal((await post("/api/setup", credentials)).status, 403);
  const saved = fs.readFileSync(path.join(temp, "auth.json"), "utf8");
  assert.ok(!saved.includes(credentials.password));
  assert.equal((await request("/")).status, 200);
  for (const endpoint of ["/api/status", "/api/sales?days=7", "/api/promotions", "/api/ads", "/api/report", "/api/report.xlsx", "/api/imports"]) assert.equal((await request(endpoint)).status, 200, endpoint);
  assert.equal((await post("/api/sales/refresh", {}, { headers: { "X-CSRF-Token": "wrong" } })).status, 403);
  assert.equal((await post("/api/sales/refresh", {})).status, 200);
  assert.equal((await post("/api/affiliates/send", {})).status, 409);
  const csv = "Nama Toko,Bulan,Omset,Pesanan,Biaya Iklan,Penjualan Iklan\nQA Store,Okt 2026,1000000,10,100000,500000";
  const upload = await request("/api/imports/upload?filename=qa-report.csv", { method: "POST", body: csv, headers: { "Content-Type": "text/csv" } });
  assert.equal(upload.status, 200);
  const imports = await (await request("/api/imports")).json();
  assert.equal(imports.files.length, 1);
  const store = (await (await request("/api/status")).json()).shops.find((shop) => shop.name === "QA Store");
  assert.ok(store);
  assert.equal((await post("/api/shops/rename", { id: store.id, name: "QA Renamed Store" })).status, 200);
  assert.equal((await post("/api/imports/delete", { id: imports.files[0].id })).status, 200);
  assert.equal((await (await request("/api/imports")).json()).files.length, 0);
  assert.equal((await request("/auth/callback?code=x&shop_id=1&state=wrong")).status, 403);
  const oldCookie = cookie;
  assert.equal((await post("/api/logout", {})).status, 200);
  assert.equal((await request("/api/status", { headers: { Cookie: oldCookie } })).status, 401);
  cookie = "";
  assert.equal((await post("/api/login", { ...credentials, password: "wrong" })).status, 401);
  assert.equal((await post("/api/login", credentials)).status, 200);
  for (let i = 0; i < 8; i++) assert.equal((await post("/api/login", { ...credentials, password: "wrong" })).status, 401);
  assert.equal((await post("/api/login", credentials)).status, 429);
});

test("public setup is closed and hosted session signatures cannot be forged", async () => {
  const encoded = await passwordHash("A long hosted passphrase");
  const auth = createAuth({ file: "/nonexistent/auth.json", hosted: true, adminEmail: "admin@example.test", adminPasswordHash: encoded, sessionSecret: "x".repeat(48) });
  const req = { headers: { host: "dashboard.example.test", origin: "https://dashboard.example.test" }, socket: { remoteAddress: "127.0.0.1" } };
  let cookie;
  const res = { setHeader: (_name, value) => { cookie = value; } };
  await assert.rejects(auth.setup(req, res, {}), { status: 403 });
  await auth.login(req, res, { email: "admin@example.test", password: "A long hosted passphrase" });
  assert.match(cookie, /; Secure/);
  req.headers.cookie = cookie.split(";")[0];
  assert.equal(auth.session(req).email, "admin@example.test");
  req.headers.cookie += "tampered";
  assert.equal(auth.session(req), null);
  const unconfigured = createAuth({ hosted: true, file: "/nonexistent/auth.json" });
  assert.equal(unconfigured.status(req).needsSetup, false);
  assert.equal(unconfigured.status(req).configured, false);
});
