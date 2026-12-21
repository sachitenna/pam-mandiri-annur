import Link from "next/link";

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center bg-[var(--bg)] px-5">
      <div className="w-full max-w-md rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center shadow-[var(--shadow-soft)]">
        <p className="text-[11px] font-semibold tracking-[0.18em] text-aqua-600 uppercase">404</p>
        <h1 className="mt-2 text-xl font-semibold tracking-tight text-ink-950">Halaman tidak ditemukan</h1>
        <p className="mt-1.5 text-sm leading-relaxed text-[var(--muted)]">
          Alamat yang Anda buka tidak tersedia atau sudah dipindahkan.
        </p>
        <Link
          href="/dashboard"
          className="mt-6 inline-flex items-center justify-center rounded-xl bg-aqua-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-aqua-700"
        >
          Ke dashboard
        </Link>
      </div>
    </main>
  );
}
