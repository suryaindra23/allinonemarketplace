import { config } from "./config.js";

// Semua batas hari memakai zona waktu toko (default Asia/Jakarta / WIB).

const fmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: config.timezone,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** epoch detik/ms → "YYYY-MM-DD" di zona waktu toko. */
export const dayKey = (epochMs) => fmt.format(new Date(epochMs));

export const today = () => dayKey(Date.now());

/** Offset zona waktu (menit) pada saat tertentu, mis. +420 untuk WIB. */
function tzOffsetMin(epochMs) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: config.timezone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(epochMs));
  const v = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const asUtc = Date.UTC(+v.year, +v.month - 1, +v.day, +v.hour, +v.minute, +v.second);
  return Math.round((asUtc - epochMs) / 60_000);
}

/** "YYYY-MM-DD" → epoch ms awal hari tersebut di zona waktu toko. */
export function dayStart(key) {
  const [y, m, d] = key.split("-").map(Number);
  const guess = Date.UTC(y, m - 1, d);
  return guess - tzOffsetMin(guess) * 60_000;
}

export const dayEnd = (key) => dayStart(addDays(key, 1)) - 1;

export function addDays(key, n) {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Daftar hari dari `from` sampai `to` (inklusif). */
export function dayRange(from, to) {
  const out = [];
  for (let k = from; k <= to; k = addDays(k, 1)) out.push(k);
  return out;
}

/** "YYYY-MM-DD" → "DD-MM-YYYY" (format tanggal API iklan Shopee). */
export const toAdsDate = (key) => key.split("-").reverse().join("-");
export const fromAdsDate = (s) => (/^\d{2}-\d{2}-\d{4}$/.test(s) ? s.split("-").reverse().join("-") : s);
