import type { Metadata } from "next";
import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { getSessionUser } from "@/lib/auth";
import { roleLabel } from "@/lib/rbac";

export const metadata: Metadata = { title: "Akses Ditolak" };

export default async function AccessDeniedPage() {
  const user = await getSessionUser();

  return (
    <div className="mx-auto max-w-lg py-10">
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 text-center shadow-[var(--shadow-soft)] sm:p-8">
        <span className="mx-auto mb-4 grid size-12 place-items-center rounded-2xl bg-warn-100 text-warn-600">
          <ShieldAlert size={22} />
        </span>
        <p className="text-[11px] font-semibold tracking-[0.18em] text-aqua-600 uppercase">403</p>
        <h1 className="mt-2 text-lg font-semibold text-ink-950">Akses ditolak</h1>
        <p className="mx-auto mt-1.5 max-w-sm text-sm leading-relaxed text-[var(--muted)]">
          Peran Anda{user ? ` (${roleLabel(user.role)})` : ""} tidak memiliki izin untuk membuka
          halaman ini. Hubungi administrator bila memang membutuhkannya.
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          <Link
            href="/dashboard"
            className="inline-flex items-center justify-center inline-flex min-h-11 items-center justify-center rounded-xl bg-aqua-600 px-3.5 py-2 text-sm font-medium text-white transition hover:bg-aqua-700"
          >
            Ke dashboard
          </Link>
          <Link
            href="/notifikasi"
            className="inline-flex items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-sm font-medium text-ink-700 transition hover:bg-[var(--bg)]"
          >
            Lihat notifikasi
          </Link>
        </div>
      </div>
    </div>
  );
}
