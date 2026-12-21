"use server";

import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { z } from "zod";
import { prisma } from "@/lib/db";
import {
  checkLoginBlock,
  clearLoginFailures,
  clientIp,
  createSession,
  destroySession,
  hashPassword,
  normalizeAccountKey,
  passwordProblems,
  registerLoginFailure,
  verifyPassword,
} from "@/lib/auth";
import { isStaffRole } from "@/lib/rbac";
import { publicSetupEnabled } from "@/lib/setup-guard";

export type ActionState = { error?: string; success?: string };

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Format email tidak valid."),
  password: z.string().min(1, "Password wajib diisi."),
});

export async function loginAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = loginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const { email, password } = parsed.data;
  const accountKey = normalizeAccountKey(email);
  const ip = clientIp(await headers());

  const block = await checkLoginBlock(accountKey, ip);
  // Blokir per-IP bersifat keras. Blokir per-akun tidak mengunci pemilik yang
  // tahu password benarnya (lihat di bawah), supaya penyerang tidak bisa
  // melumpuhkan akun korban hanya dengan salah password berulang-ulang.
  if (block?.scope === "ip") {
    return { error: tooManyMessage(block.retryAfterMs) };
  }

  const user = await prisma.user.findUnique({ where: { email } });
  const ok = user ? await verifyPassword(password, user.passwordHash) : false;

  if (!user || !ok) {
    const nowBlocked = await registerLoginFailure(accountKey, ip);
    // Saat akun sedang diblokir, percobaan dengan password salah dijawab
    // dengan pesan throttle (bukan "email atau password salah") supaya jelas
    // bahwa brute force sedang dibatasi.
    if (nowBlocked) return { error: tooManyMessage(nowBlocked.retryAfterMs) };
    // Pesan generik: tidak membedakan email tidak terdaftar vs password salah.
    return { error: "Email atau password salah." };
  }
  if (user.status !== "ACTIVE") {
    return { error: "Akun ini tidak aktif. Hubungi administrator." };
  }
  // Aplikasi ini internal: akun non-staf (mis. sisa role CUSTOMER) tidak diberi
  // sesi sama sekali, walau passwordnya benar.
  if (!isStaffRole(user.role)) {
    return { error: "Akun ini tidak memiliki akses ke aplikasi internal." };
  }

  await clearLoginFailures(accountKey, ip);
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await createSession(user.id);

  redirect("/dashboard");
}

function tooManyMessage(retryAfterMs: number): string {
  const minutes = Math.max(1, Math.ceil(retryAfterMs / 60000));
  return `Terlalu banyak percobaan gagal. Coba lagi dalam ${minutes} menit.`;
}

export async function logoutAction(): Promise<void> {
  await destroySession();
  redirect("/login");
}

const setupSchema = z
  .object({
    name: z.string().trim().min(2, "Nama minimal 2 karakter."),
    email: z.string().trim().toLowerCase().email("Format email tidak valid."),
    password: z.string().min(1, "Password wajib diisi."),
    confirm: z.string().min(1, "Konfirmasi password wajib diisi."),
  })
  .refine((d) => d.password === d.confirm, { message: "Konfirmasi password tidak sama.", path: ["confirm"] });

/**
 * Membuat administrator pertama. Hanya boleh jalan bila belum ada satu pun pengguna.
 * Tidak ada password bawaan di kode.
 */
export async function setupAdminAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  // Proteksi utama: di production bootstrap administrator HANYA lewat CLI
  // (scripts/set-admin.mjs). Pengunjung pertama tidak boleh mengambil alih.
  if (!publicSetupEnabled()) {
    return { error: "Setup mandiri tidak tersedia. Hubungi administrator sistem." };
  }

  const existing = await prisma.user.count();
  if (existing > 0) {
    return { error: "Sistem sudah memiliki pengguna. Halaman setup tidak berlaku lagi." };
  }

  const parsed = setupSchema.safeParse({
    name: formData.get("name"),
    email: formData.get("email"),
    password: formData.get("password"),
    confirm: formData.get("confirm"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const problem = passwordProblems(parsed.data.password);
  if (problem) return { error: problem };

  const passwordHash = await hashPassword(parsed.data.password);

  const created = await prisma.$transaction(async (tx) => {
    const count = await tx.user.count();
    if (count > 0) throw new Error("CONFLICT: Sistem sudah memiliki pengguna.");
    return tx.user.create({
      data: {
        name: parsed.data.name,
        email: parsed.data.email,
        passwordHash,
        role: "SUPER_ADMIN",
        status: "ACTIVE",
      },
      select: { id: true },
    });
  });

  await prisma.auditLog.create({
    data: {
      actorId: created.id,
      action: "user.setup",
      entity: "User",
      entityId: created.id,
      after: { role: "SUPER_ADMIN", email: parsed.data.email },
      ip: (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
    },
  });

  await createSession(created.id);
  redirect("/pengaturan?onboarding=1");
}

const forgotSchema = z.object({
  email: z.string().trim().toLowerCase().email("Format email tidak valid."),
});

/**
 * Permintaan reset password.
 *
 * Reset mandiri DINONAKTIFKAN untuk rilis ini karena belum ada kanal
 * pengiriman (email) yang terkonfigurasi. Membuat token lalu menaruhnya di log
 * server berarti tautan reset beredar lewat log/agregator/backup — itu
 * kebocoran, bukan solusi.
 *
 * Perilaku sekarang:
 *   - tidak membuat token apa pun,
 *   - tidak menulis apa pun ke log,
 *   - memberi instruksi yang sama untuk email terdaftar maupun tidak
 *     (tidak membocorkan keberadaan akun).
 *
 * Jalur resmi: administrator sistem menyetel ulang password lewat CLI
 * `node scripts/set-admin.mjs --email <email> --reset-password`.
 */
export async function requestResetAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = forgotSchema.safeParse({ email: formData.get("email") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };

  return {
    success:
      "Permintaan dicatat. Pengaturan ulang password dilakukan oleh administrator sistem; " +
      "hubungi pengelola PAM untuk verifikasi identitas. Tidak ada email yang dikirim otomatis.",
  };
}

const resetSchema = z
  .object({
    token: z.string().min(10, "Token tidak valid."),
    password: z.string().min(1, "Password wajib diisi."),
    confirm: z.string().min(1, "Konfirmasi password wajib diisi."),
  })
  .refine((d) => d.password === d.confirm, { message: "Konfirmasi password tidak sama.", path: ["confirm"] });

export async function resetPasswordAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  // Rilis ini tidak punya kanal pengiriman tautan reset yang aman, jadi
  // pemakaian token reset dimatikan total sampai kanal itu tersedia.
  if (process.env.PASSWORD_RESET_ENABLED !== "1") {
    return {
      error:
        "Reset password mandiri dinonaktifkan. Hubungi administrator sistem untuk pengaturan ulang.",
    };
  }

  const parsed = resetSchema.safeParse({
    token: formData.get("token"),
    password: formData.get("password"),
    confirm: formData.get("confirm"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };

  const problem = passwordProblems(parsed.data.password);
  if (problem) return { error: problem };

  const { verifyResetTokenHash } = await import("@/lib/auth");
  const candidates = await prisma.passwordReset.findMany({
    where: { usedAt: null, expiresAt: { gt: new Date() } },
    select: { id: true, tokenHash: true, userId: true },
  });
  const match = candidates.find((c) => verifyResetTokenHash(parsed.data.token, c.tokenHash));
  if (!match) return { error: "Token reset tidak valid atau sudah kedaluwarsa." };

  const passwordHash = await hashPassword(parsed.data.password);
  await prisma.$transaction([
    prisma.user.update({ where: { id: match.userId }, data: { passwordHash } }),
    prisma.passwordReset.update({ where: { id: match.id }, data: { usedAt: new Date() } }),
    prisma.session.deleteMany({ where: { userId: match.userId } }),
  ]);

  return { success: "Password berhasil diperbarui. Silakan masuk dengan password baru." };
}
