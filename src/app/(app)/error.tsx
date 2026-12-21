"use client";

import { useEffect } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="mx-auto max-w-lg py-10">
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 text-center shadow-[var(--shadow-soft)] sm:p-8">
        <span className="mx-auto mb-4 grid size-12 place-items-center rounded-2xl bg-bad-100 text-bad-600">
          <AlertTriangle size={22} />
        </span>
        <h1 className="text-lg font-semibold text-ink-950">Halaman gagal dimuat</h1>
        <p className="mx-auto mt-1.5 max-w-sm text-sm leading-relaxed text-[var(--muted)]">
          Terjadi kesalahan saat mengambil data. Data yang tersimpan tidak terpengaruh.
        </p>
        {error.digest && (
          <p className="mt-3 font-mono text-[11px] text-ink-400">Kode: {error.digest}</p>
        )}
        <button
          type="button"
          onClick={reset}
          className="mt-5 inline-flex items-center justify-center gap-2 inline-flex min-h-11 items-center justify-center rounded-xl bg-aqua-600 px-3.5 py-2 text-sm font-medium text-white shadow-[0_1px_2px_rgba(18,59,80,0.12)] transition hover:bg-aqua-700"
        >
          <RotateCcw size={15} /> Coba lagi
        </button>
      </div>
    </div>
  );
}
