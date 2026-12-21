import type { Metadata } from "next";
import { ForgotForm } from "./forms";

export const metadata: Metadata = { title: "Lupa Password" };

export default function ForgotPasswordPage() {
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-sm">
        <h1 className="text-xl font-semibold text-ink-950">Lupa password</h1>
        <p className="mt-1 mb-5 text-sm text-[var(--muted)]">
          Pengaturan ulang password dilakukan oleh administrator sistem. Isi email akun Anda untuk
          melihat prosedurnya — tidak ada email yang dikirim otomatis oleh aplikasi ini.
        </p>
        <ForgotForm />
      </div>
    </main>
  );
}
