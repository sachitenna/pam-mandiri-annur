import type { Metadata } from "next";
import { ResetForm } from "../forgot-password/forms";

export const metadata: Metadata = {
  title: "Reset Password",
  // Tautan reset tidak boleh terbawa ke referrer pihak lain.
  referrer: "no-referrer",
};

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;
  // Reset mandiri mati sampai kanal pengiriman token yang aman tersedia.
  const enabled = process.env.PASSWORD_RESET_ENABLED === "1";

  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-sm">
        <h1 className="text-xl font-semibold text-ink-950">Atur password baru</h1>
        {!enabled ? (
          <p className="mt-3 rounded-lg border border-line bg-surface px-3 py-2 text-sm leading-relaxed text-[var(--muted)]">
            Reset password mandiri sedang dinonaktifkan. Hubungi administrator sistem untuk
            pengaturan ulang password akun Anda.
          </p>
        ) : (
          <>
            <p className="mt-1 mb-5 text-sm text-[var(--muted)]">
              Tautan ini hanya dapat dipakai satu kali dan berlaku 30 menit sejak dibuat.
            </p>
            {token ? (
              <ResetForm token={token} />
            ) : (
              <p className="rounded-lg border border-bad-500/30 bg-bad-100/70 px-3 py-2 text-sm leading-relaxed text-bad-600">
                Token reset tidak ditemukan pada tautan.
              </p>
            )}
          </>
        )}
      </div>
    </main>
  );
}
