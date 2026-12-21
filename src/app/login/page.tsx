import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { AuthShell } from "@/components/auth-shell";
import { LoginForm } from "./login-form";
import { publicSetupEnabled } from "@/lib/setup-guard";

export const metadata: Metadata = { title: "Masuk" };

export default async function LoginPage() {
  const user = await getSessionUser();
  if (user) redirect("/dashboard");

  const userCount = await prisma.user.count();
  if (userCount === 0) {
    // Di luar production, pengunjung pertama boleh membuat Super Admin sendiri.
    if (publicSetupEnabled()) redirect("/setup");
    // Di production /setup sengaja 404. Jangan redirect ke halaman mati:
    // tampilkan instruksi agar operator membuat akun lewat CLI.
    return (
      <AuthShell
        orgName="PAM Mandiri Annur"
        title="Belum ada akun administrator"
        description="Database ini belum memiliki pengguna. Administrator sistem harus membuat akun Super Admin dari shell server."
      >
        <div className="space-y-3 text-sm text-[var(--muted)]">
          <p>Jalankan perintah berikut di folder aplikasi:</p>
          <pre className="overflow-x-auto rounded-lg bg-ink-950 p-3 text-xs text-ink-50">
            {"node scripts/set-admin.mjs --email admin@domain-anda --name \"Nama Admin\" --db pam_mandiri_annur"}
          </pre>
          <p>Setelah akun dibuat, muat ulang halaman ini.</p>
        </div>
      </AuthShell>
    );
  }

  const settings = await getSettings();

  return (
    <AuthShell
      orgName={settings.orgName ?? "PAM Mandiri Annur"}
      title="Masuk ke akun Anda"
      description="Gunakan email dan password yang diberikan administrator."
      footer="Butuh bantuan akses? Hubungi administrator sistem."
    >
      <LoginForm />
    </AuthShell>
  );
}
