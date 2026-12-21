import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { publicSetupEnabled } from "@/lib/setup-guard";
import { Notice } from "@/components/ui";
import { AuthShell } from "@/components/auth-shell";
import { SetupForm } from "./setup-form";

export const metadata: Metadata = { title: "Setup Awal" };

/* Halaman ini membaca jumlah pengguna, jadi tidak boleh diprerender statis:
   kalau di-cache, formulir setup bisa muncul lagi setelah admin dibuat. */
export const dynamic = "force-dynamic";

export default async function SetupPage() {
  // Di production halaman ini sama sekali tidak ada. Bootstrap administrator
  // dilakukan operator lewat CLI (scripts/set-admin.mjs), bukan pengunjung
  // pertama yang kebetulan membuka aplikasi.
  if (!publicSetupEnabled()) notFound();

  const count = await prisma.user.count();
  if (count > 0) redirect("/login");

  return (
    <AuthShell
      orgName="PAM Mandiri Annur"
      title="Buat akun administrator"
      description="Aplikasi belum memiliki pengguna. Akun pertama otomatis menjadi Super Administrator dan bertanggung jawab menyiapkan tarif, wilayah, serta pelanggan."
      aside={{
        heading: "Langkah pertama sebelum operasional dimulai.",
        points: [
          { text: "Tentukan akun administrator yang Anda pegang sendiri." },
          { text: "Atur tarif, wilayah layanan, dan kategori pelanggan setelah masuk." },
          { text: "Tidak ada password bawaan pada aplikasi ini." },
        ],
      }}
      footer="Password disimpan sebagai hash Argon2id, bukan teks biasa."
    >
      <div className="mb-5">
        <Notice tone="info">
          Tidak ada password bawaan. Password ditentukan sendiri di sini dan disimpan sebagai hash
          Argon2id.
        </Notice>
      </div>
      <SetupForm />
    </AuthShell>
  );
}
