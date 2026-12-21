import "server-only";

import { randomUUID } from "node:crypto";
import { prisma } from "./db";

/**
 * Rate limit login yang persisten (PostgreSQL).
 *
 * Kenapa tidak in-memory: Map hilang saat proses restart dan tidak dibagi antar
 * instance/worker, jadi penyerang cukup menunggu restart atau mengenai instance
 * lain. Tabel `login_attempts` dipakai bersama oleh semua proses.
 *
 * Dua cakupan (scope):
 *   - "account": identitas akun ternormalisasi (email lowercase).
 *   - "ip"     : alamat klien, HANYA dipakai bila TRUST_PROXY=1.
 *
 * Kebijakan sengaja asimetris supaya penyerang tidak bisa mengunci akun korban
 * hanya dengan menembak email korban:
 *   - account: 10 kegagalan / 15 menit  -> blokir 15 menit untuk password salah,
 *              TETAPI password yang benar tetap diterima (lihat loginAction).
 *   - ip     : 30 kegagalan / 15 menit  -> blokir 30 menit (keras).
 */

export type LimitConfig = { scope: string; maxFailures: number; windowMinutes: number; blockMinutes: number };

export const LIMITS: Record<"account" | "ip", LimitConfig> = {
  account: { scope: "account", maxFailures: 10, windowMinutes: 15, blockMinutes: 15 },
  ip: { scope: "ip", maxFailures: 30, windowMinutes: 15, blockMinutes: 30 },
};

export type BlockInfo = { scope: "account" | "ip"; retryAfterMs: number };

/** Email/identitas akun dinormalisasi supaya "Budi@X" dan "budi@x" satu ember. */
export function normalizeAccountKey(email: string): string {
  return email.trim().toLowerCase().slice(0, 254);
}

/**
 * IP klien dari header permintaan.
 *
 * `x-forwarded-for` gampang dipalsukan klien. Karena itu header ini HANYA
 * dipercaya bila operator menyetel TRUST_PROXY=1, artinya aplikasi memang
 * berada di belakang reverse proxy yang dikendalikan operator dan proxy itu
 * menimpa header tersebut. Tanpa TRUST_PROXY, rate limit per-IP dinonaktifkan
 * (bukan dipercaya mentah-mentah) dan hanya limit per-akun yang berlaku.
 */
export function clientIp(h: Headers, env: Record<string, string | undefined> = process.env): string | null {
  if (env.TRUST_PROXY !== "1") return null;
  const forwarded = h.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  const real = h.get("x-real-ip")?.trim();
  if (real) return real.slice(0, 64);
  return null;
}

type AttemptRow = { failures: number; blocked_until: Date | null };

/** Tambah satu kegagalan secara atomik (satu statement, aman untuk request paralel). */
async function bump(cfg: LimitConfig, identifier: string): Promise<AttemptRow> {
  const windowInterval = `${cfg.windowMinutes} minutes`;
  const blockInterval = `${cfg.blockMinutes} minutes`;

  const rows = await prisma.$queryRaw<AttemptRow[]>`
    INSERT INTO login_attempts (id, scope, identifier, failures, window_start, blocked_until, updated_at)
    VALUES (${randomUUID()}, ${cfg.scope}, ${identifier}, 1, now(), NULL, now())
    ON CONFLICT (scope, identifier) DO UPDATE SET
      failures = CASE
        WHEN login_attempts.window_start < now() - (${windowInterval})::interval THEN 1
        ELSE login_attempts.failures + 1
      END,
      window_start = CASE
        WHEN login_attempts.window_start < now() - (${windowInterval})::interval THEN now()
        ELSE login_attempts.window_start
      END,
      blocked_until = CASE
        -- jendela baru: hapus blokir lama
        WHEN login_attempts.window_start < now() - (${windowInterval})::interval THEN NULL
        -- sudah diblokir: jangan perpanjang terus (cegah blokir tanpa akhir)
        WHEN login_attempts.blocked_until IS NOT NULL AND login_attempts.blocked_until > now() THEN login_attempts.blocked_until
        WHEN (login_attempts.failures + 1) >= ${cfg.maxFailures} THEN now() + (${blockInterval})::interval
        ELSE NULL
      END,
      updated_at = now()
    RETURNING failures, blocked_until
  `;
  return rows[0] ?? { failures: 0, blocked_until: null };
}

async function readBlock(cfg: LimitConfig, identifier: string): Promise<BlockInfo | null> {
  const rows = await prisma.$queryRaw<AttemptRow[]>`
    SELECT failures, blocked_until FROM login_attempts
    WHERE scope = ${cfg.scope} AND identifier = ${identifier}
  `;
  const row = rows[0];
  if (!row?.blocked_until) return null;
  const remaining = row.blocked_until.getTime() - Date.now();
  if (remaining <= 0) return null;
  return { scope: cfg.scope as "account" | "ip", retryAfterMs: remaining };
}

/** Cek blokir tanpa menambah kegagalan. */
export async function checkLoginBlock(accountKey: string, ip: string | null): Promise<BlockInfo | null> {
  if (ip) {
    const byIp = await readBlock(LIMITS.ip, ip);
    if (byIp) return byIp;
  }
  return readBlock(LIMITS.account, accountKey);
}

/** Catat kegagalan login pada kedua cakupan. */
export async function registerLoginFailure(accountKey: string, ip: string | null): Promise<BlockInfo | null> {
  const accountRow = await bump(LIMITS.account, accountKey);
  let byIp: BlockInfo | null = null;
  if (ip) {
    const ipRow = await bump(LIMITS.ip, ip);
    if (ipRow.blocked_until && ipRow.blocked_until.getTime() > Date.now()) {
      byIp = { scope: "ip", retryAfterMs: ipRow.blocked_until.getTime() - Date.now() };
    }
  }
  if (byIp) return byIp;
  if (accountRow.blocked_until && accountRow.blocked_until.getTime() > Date.now()) {
    return { scope: "account", retryAfterMs: accountRow.blocked_until.getTime() - Date.now() };
  }
  await maybePrune();
  return null;
}

/** Login berhasil: bersihkan ember akun dan IP. */
export async function clearLoginFailures(accountKey: string, ip: string | null): Promise<void> {
  await prisma.$executeRaw`DELETE FROM login_attempts WHERE scope = 'account' AND identifier = ${accountKey}`;
  if (ip) {
    await prisma.$executeRaw`DELETE FROM login_attempts WHERE scope = 'ip' AND identifier = ${ip}`;
  }
}

/**
 * Bersihkan record lama supaya tabel tidak tumbuh tanpa batas.
 * Dipanggil sesekali (peluang 5%) agar tidak membebani tiap request.
 */
async function maybePrune(): Promise<void> {
  if (Math.random() > 0.05) return;
  try {
    await prisma.$executeRaw`DELETE FROM login_attempts WHERE updated_at < now() - interval '1 day'`;
  } catch {
    // pembersihan bersifat best-effort; jangan gagalkan login karenanya
  }
}

/** Untuk laporan/diagnostik: jumlah baris rate limit saat ini. */
export async function rateLimitRowCount(): Promise<number> {
  const rows = await prisma.$queryRaw<{ c: number }[]>`SELECT count(*)::int AS c FROM login_attempts`;
  return rows[0]?.c ?? 0;
}
