"use client";

export function PrintButton({ label = "Cetak" }: { label?: string }) {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-white px-2.5 py-1.5 text-xs font-medium text-ink-700 transition hover:border-ink-300 hover:bg-ink-50"
    >
      {label}
    </button>
  );
}
