import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const scrypt = promisify(crypto.scrypt);
const COOKIE = "marketplace_session";
const SESSION_MS = 8 * 60 * 60_000;
const fail = (status, message) => Object.assign(new Error(message), { status });
const digest = (value) => crypto.createHash("sha256").update(value).digest("hex");

export async function passwordHash(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = await scrypt(password, salt, 64);
  return `${salt}:${hash.toString("hex")}`;
}

async function passwordMatches(password, encoded) {
  if (!/^[a-f0-9]{32}:[a-f0-9]{128}$/.test(encoded ?? "")) return false;
  const [salt, hex] = encoded.split(":");
  const actual = await scrypt(password, salt, 64);
  return crypto.timingSafeEqual(actual, Buffer.from(hex, "hex"));
}

export function createAuth({ file, adminEmail = "", adminPasswordHash = "", sessionSecret = "", hosted = false }) {
  const attempts = new Map();
  let settingUp = false;
  const envConfigured = Boolean(adminEmail && /^[a-f0-9]{32}:[a-f0-9]{128}$/.test(adminPasswordHash) && sessionSecret.length >= 32);
  function read() {
    try { return JSON.parse(fs.readFileSync(file, "utf8")); }
    catch (error) {
      if (error.code === "ENOENT") return { sessions: [] };
      throw fail(503, "Konfigurasi akun tidak dapat dibaca. Hubungi pengelola dashboard.");
    }
  }
  function save(data) {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const temp = `${file}.${crypto.randomBytes(6).toString("hex")}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(data), { mode: 0o600 });
    fs.renameSync(temp, file);
  }
  function account() {
    if (envConfigured) return { email: adminEmail.trim().toLowerCase(), passwordHash: adminPasswordHash, secret: sessionSecret };
    if (hosted) return null;
    return read().account ?? null;
  }
  function localSetup(req) {
    const host = (req.headers.host ?? "").split(":")[0];
    return !hosted && ["localhost", "127.0.0.1"].includes(host) &&
      ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress) &&
      !req.headers["x-forwarded-for"] && !req.headers["x-forwarded-host"];
  }
  function session(req) {
    const token = (req.headers.cookie ?? "").split(";").map((s) => s.trim()).find((s) => s.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
    if (!token || token.length > 512) return null;
    const user = account();
    if (!user) return null;
    if (envConfigured) {
      const [payload, signature] = token.split(".");
      if (!payload || !signature) return null;
      const expected = crypto.createHmac("sha256", user.secret + user.passwordHash).update(payload).digest("base64url");
      if (signature.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null;
      try {
        const data = JSON.parse(Buffer.from(payload, "base64url").toString());
        return data.expires > Date.now() && data.email === user.email ? data : null;
      } catch { return null; }
    }
    return read().sessions?.find((s) => s.hash === digest(token) && s.expires > Date.now()) ?? null;
  }
  function cookie(req, token, maxAge) {
    const secure = hosted || req.socket.encrypted;
    return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
  }
  function issue(req, res) {
    const user = account();
    const data = { email: user.email, expires: Date.now() + SESSION_MS, csrf: crypto.randomBytes(24).toString("hex") };
    let token;
    if (envConfigured) {
      const payload = Buffer.from(JSON.stringify(data)).toString("base64url");
      token = `${payload}.${crypto.createHmac("sha256", user.secret + user.passwordHash).update(payload).digest("base64url")}`;
    } else {
      token = crypto.randomBytes(32).toString("hex");
      const stored = read();
      stored.sessions = [...(stored.sessions ?? []).filter((s) => s.expires > Date.now()).slice(-19), { ...data, hash: digest(token) }];
      save(stored);
    }
    res.setHeader("Set-Cookie", cookie(req, token, SESSION_MS / 1000));
    return { authenticated: true, email: user.email, csrf: data.csrf };
  }
  function sameOrigin(req) {
    let origin;
    try { origin = new URL(req.headers.origin); } catch { throw fail(403, "Permintaan harus berasal dari halaman dashboard."); }
    const expectedProtocol = hosted || req.socket.encrypted ? "https:" : "http:";
    if (origin.host !== req.headers.host || origin.protocol !== expectedProtocol) throw fail(403, "Asal permintaan tidak diizinkan.");
  }
  return {
    session,
    sameOrigin,
    status(req) {
      const current = session(req);
      return { authenticated: Boolean(current), email: current?.email, csrf: current?.csrf,
        needsSetup: !account() && localSetup(req), configured: Boolean(account()) };
    },
    async setup(req, res, { email, password, confirmPassword }) {
      if (!localSetup(req) || account() || settingUp) throw fail(403, "Pembuatan akun tidak tersedia.");
      email = String(email ?? "").trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw fail(400, "Masukkan alamat email yang valid.");
      if (typeof password !== "string" || password.length < 12 || password.length > 256) throw fail(400, "Gunakan kata sandi 12 sampai 256 karakter.");
      if (password !== confirmPassword) throw fail(400, "Konfirmasi kata sandi belum sama.");
      settingUp = true;
      try {
        const encoded = await passwordHash(password);
        save({ account: { email, passwordHash: encoded }, sessions: [] });
        return issue(req, res);
      } finally { settingUp = false; }
    },
    async login(req, res, { email, password }) {
      const key = String(email ?? "").trim().toLowerCase().slice(0, 254);
      const now = Date.now();
      for (const [id, value] of attempts) if (value.until < now) attempts.delete(id);
      const identity = hosted ? (req.headers["x-forwarded-for"] ?? req.socket.remoteAddress) : req.socket.remoteAddress;
      const throttleKey = String(identity).split(",")[0];
      const limit = attempts.get(throttleKey) ?? { count: 0, until: now + 5 * 60_000 };
      if (limit.count >= 8) throw fail(429, "Terlalu banyak percobaan. Coba lagi dalam 5 menit.");
      limit.count++;
      attempts.set(throttleKey, limit);
      const user = account();
      if (!user) throw fail(503, "Akun admin belum dikonfigurasi oleh pengelola.");
      const valid = typeof password === "string" && password.length <= 256 && await passwordMatches(password, user.passwordHash);
      if (!valid || key !== user.email) throw fail(401, "Email atau kata sandi belum cocok.");
      attempts.delete(throttleKey);
      return issue(req, res);
    },
    logout(req, res) {
      const current = session(req);
      if (!envConfigured && current) {
        const stored = read();
        stored.sessions = (stored.sessions ?? []).filter((s) => s.hash !== current.hash);
        save(stored);
      }
      res.setHeader("Set-Cookie", cookie(req, "", 0));
      return { ok: true };
    },
  };
}
