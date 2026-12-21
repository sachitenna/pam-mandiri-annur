import "server-only";

import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { getSessionUser, type SessionUser } from "./auth";
import { hasPermission, type Permission } from "./rbac";

export function jsonOk<T>(data: T, status = 200) {
  return NextResponse.json({ ok: true, data }, { status });
}

export function jsonError(message: string, status = 400, extra?: Record<string, unknown>) {
  return NextResponse.json({ ok: false, error: message, ...extra }, { status });
}

export type Guarded = { user: SessionUser };

/**
 * Bungkus route handler dengan autentikasi + otorisasi permission.
 * Semua pengecekan terjadi di server; klien tidak bisa melewatinya.
 */
export async function withPermission(
  permission: Permission,
  handler: (ctx: Guarded) => Promise<Response>
): Promise<Response> {
  const user = await getSessionUser();
  if (!user) return jsonError("Sesi tidak valid atau sudah berakhir.", 401);
  if (!hasPermission(user.role, permission)) return jsonError("Anda tidak berhak melakukan tindakan ini.", 403);
  try {
    return await handler({ user });
  } catch (e) {
    return toErrorResponse(e);
  }
}

export async function withAuth(handler: (ctx: Guarded) => Promise<Response>): Promise<Response> {
  const user = await getSessionUser();
  if (!user) return jsonError("Sesi tidak valid atau sudah berakhir.", 401);
  try {
    return await handler({ user });
  } catch (e) {
    return toErrorResponse(e);
  }
}

export function toErrorResponse(e: unknown): Response {
  if (e instanceof ZodError) {
    const first = e.issues[0];
    return jsonError(first ? `${first.path.join(".")}: ${first.message}` : "Data tidak valid.", 422, {
      issues: e.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    });
  }
  if (e instanceof Error) {
    if (e.message === "UNAUTHENTICATED") return jsonError("Sesi tidak valid atau sudah berakhir.", 401);
    if (e.message === "FORBIDDEN") return jsonError("Anda tidak berhak melakukan tindakan ini.", 403);
    if (e.message.startsWith("CONFLICT:")) return jsonError(e.message.slice(9).trim(), 409);
    if (e.message.startsWith("NOT_FOUND:")) return jsonError(e.message.slice(10).trim(), 404);
    if (e.message.startsWith("VALIDATION:")) return jsonError(e.message.slice(11).trim(), 422);
    console.error("[api] error:", e);
    return jsonError("Terjadi kesalahan pada server.", 500);
  }
  console.error("[api] error tidak dikenal:", e);
  return jsonError("Terjadi kesalahan pada server.", 500);
}

/** Baca body JSON dengan aman. */
export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new Error("VALIDATION: Body permintaan bukan JSON yang valid.");
  }
}

export function parseIntParam(value: string | null, fallback: number): number {
  if (!value) return fallback;
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}
