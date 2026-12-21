import "server-only";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { hash as argonHash, verify as argonVerify } from "@node-rs/argon2";
import type { Role } from "@prisma/client";
import { prisma } from "./db";
import { hasPermission, isStaffRole, type Permission } from "./rbac";
import { clientIp } from "./rate-limit";

const SESSION_COOKIE = "pam_session";
const SESSION_TTL_MS = 1000 * 60 * 60 * 8; // 8 jam

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  role: Role;
};

// --- password ---------------------------------------------------------------

export async function hashPassword(plain: string): Promise<string> {
  return argonHash(plain, {
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
    algorithm: 2, // Argon2id
  });
}

export async function verifyPassword(plain: string, stored: string): Promise<boolean> {
  try {
    return await argonVerify(stored, plain);
  } catch {
    return false;
  }
}

export function passwordProblems(password: string): string | null {
  if (password.length < 10) return "Password minimal 10 karakter.";
  if (!/[a-z]/.test(password)) return "Password harus memuat huruf kecil.";
  if (!/[A-Z]/.test(password)) return "Password harus memuat huruf besar.";
  if (!/[0-9]/.test(password)) return "Password harus memuat angka.";
  return null;
}

// --- token helpers ----------------------------------------------------------

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

// Rate limit login sekarang persisten di PostgreSQL: lihat src/lib/rate-limit.ts.
export {
  checkLoginBlock,
  clearLoginFailures,
  clientIp,
  normalizeAccountKey,
  registerLoginFailure,
} from "./rate-limit";

// --- session ----------------------------------------------------------------

export async function createSession(userId: string): Promise<void> {
  const raw = randomBytes(32).toString("hex");
  const hdrs = await headers();
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  await prisma.session.create({
    data: {
      userId,
      tokenHash: sha256(raw),
      // Hanya dipercaya bila TRUST_PROXY=1 (lihat src/lib/rate-limit.ts).
      ip: clientIp(hdrs),
      userAgent: hdrs.get("user-agent")?.slice(0, 250) ?? null,
      expiresAt,
    },
  });

  const jar = await cookies();
  jar.set(SESSION_COOKIE, raw, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
}

export async function destroySession(): Promise<void> {
  const jar = await cookies();
  const raw = jar.get(SESSION_COOKIE)?.value;
  if (raw) {
    await prisma.session.deleteMany({ where: { tokenHash: sha256(raw) } });
  }
  jar.delete(SESSION_COOKIE);
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const jar = await cookies();
  const raw = jar.get(SESSION_COOKIE)?.value;
  if (!raw) return null;

  const session = await prisma.session.findUnique({
    where: { tokenHash: sha256(raw) },
    include: { user: { select: { id: true, name: true, email: true, role: true, status: true } } },
  });

  if (!session) return null;
  if (session.expiresAt.getTime() < Date.now()) {
    await prisma.session.delete({ where: { id: session.id } }).catch(() => {});
    return null;
  }
  if (session.user.status !== "ACTIVE") return null;
  // Hanya peran staf yang diakui. Akun non-staf (mis. sisa role CUSTOMER)
  // diperlakukan seperti tidak punya sesi sama sekali.
  if (!isStaffRole(session.user.role)) return null;

  return {
    id: session.user.id,
    name: session.user.name,
    email: session.user.email,
    role: session.user.role,
  };
}

/** Wajib login. Dipakai di setiap route/halaman terproteksi. */
export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) throw new Error("UNAUTHENTICATED");
  return user;
}

/** Wajib punya permission tertentu - ini gerbang otorisasi backend. */
export async function requirePermission(permission: Permission): Promise<SessionUser> {
  const user = await requireUser();
  if (!hasPermission(user.role, permission)) throw new Error("FORBIDDEN");
  return user;
}

/**
 * Versi khusus halaman (server component).
 * Kalau memakai requirePermission, error FORBIDDEN/UNAUTHENTICATED akan jatuh ke
 * error boundary sehingga halaman menampilkan "gagal dimuat" dengan status 200.
 * Di sini kasus itu diarahkan ke halaman yang tepat.
 */
export async function requirePagePermission(permission: Permission): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (!hasPermission(user.role, permission)) redirect("/akses-ditolak");
  return user;
}

export async function assertPermission(user: SessionUser, permission: Permission): Promise<void> {
  if (!hasPermission(user.role, permission)) throw new Error("FORBIDDEN");
}

export function verifyResetTokenHash(raw: string, stored: string): boolean {
  return safeEqual(sha256(raw), stored);
}

export function newOpaqueToken(): { raw: string; hash: string } {
  const raw = randomBytes(32).toString("hex");
  return { raw, hash: sha256(raw) };
}
