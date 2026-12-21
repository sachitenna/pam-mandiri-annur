export default function AppLoading() {
  return (
    <div className="animate-[var(--animate-fade-in)]">
      <div className="mb-6 space-y-2">
        <div className="skeleton h-3 w-24 rounded-full" />
        <div className="skeleton h-6 w-56 rounded-lg" />
        <div className="skeleton h-3 w-80 max-w-full rounded-full" />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[var(--shadow-soft)]"
          >
            <div className="flex items-start justify-between">
              <div className="skeleton h-3 w-24 rounded-full" />
              <div className="skeleton size-9 rounded-xl" />
            </div>
            <div className="skeleton mt-3 h-6 w-28 rounded-lg" />
            <div className="skeleton mt-2 h-3 w-32 rounded-full" />
          </div>
        ))}
      </div>

      <div className="mt-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[var(--shadow-soft)]">
        <div className="skeleton h-4 w-40 rounded-lg" />
        <div className="mt-4 space-y-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="flex items-center gap-4">
              <div className="skeleton h-3 w-24 rounded-full" />
              <div className="skeleton h-3 flex-1 rounded-full" />
              <div className="skeleton h-3 w-20 rounded-full" />
            </div>
          ))}
        </div>
      </div>
      <span className="sr-only">Memuat data…</span>
    </div>
  );
}
