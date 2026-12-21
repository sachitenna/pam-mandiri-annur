import type { ReactNode } from "react";
import { Droplets, Gauge, Receipt, ShieldCheck } from "lucide-react";

/**
 * Kerangka halaman autentikasi (masuk, setup awal, lupa/reset password).
 * Hanya tampilan — tidak menyentuh logika autentikasi.
 */
export function AuthShell({
  orgName,
  title,
  description,
  children,
  footer,
  aside,
}: {
  orgName: string;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  aside?: { heading: string; points: { icon?: ReactNode; text: string }[] };
}) {
  const points =
    aside?.points ??
    [
      { icon: <Gauge size={15} />, text: "Pencatatan meter dan verifikasi pemakaian air." },
      { icon: <Receipt size={15} />, text: "Tagihan, pembayaran, dan kuitansi yang tertelusur." },
      { icon: <ShieldCheck size={15} />, text: "Hak akses per peran dengan audit log." },
    ];

  return (
    <main className="grid min-h-screen bg-[var(--bg)] lg:grid-cols-[1.05fr_1fr]">
      {/* Panel identitas */}
      <section className="relative hidden overflow-hidden bg-gradient-to-br from-ink-900 via-ink-900 to-ink-700 p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div
          className="pointer-events-none absolute -top-24 -right-24 size-[420px] rounded-full bg-aqua-600/25 blur-3xl"
          aria-hidden
        />
        <div
          className="pointer-events-none absolute -bottom-32 -left-16 size-[380px] rounded-full bg-aqua-500/15 blur-3xl"
          aria-hidden
        />

        <div className="relative">
          <div className="flex items-center gap-3">
            <span className="grid size-11 place-items-center rounded-2xl bg-white/10 ring-1 ring-white/15 backdrop-blur">
              <Droplets size={22} />
            </span>
            <div>
              <p className="text-sm leading-tight font-semibold">{orgName}</p>
              <p className="text-[10px] tracking-[0.16em] text-aqua-200 uppercase">Sistem Informasi Manajemen</p>
            </div>
          </div>

          <h1 className="mt-14 max-w-md text-[32px] leading-[1.15] font-semibold tracking-tight">
            {aside?.heading ?? "Kelola layanan air bersih dengan rapi dan tertelusur."}
          </h1>
          <p className="mt-4 max-w-md text-sm leading-relaxed text-ink-200">
            Satu tempat untuk data pelanggan, pemakaian air, penagihan, kas, pengaduan, dan
            pekerjaan teknis.
          </p>

          <ul className="mt-10 space-y-3.5">
            {points.map((p) => (
              <li key={p.text} className="flex items-start gap-3 text-sm text-ink-100">
                <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg bg-white/10 text-aqua-200 ring-1 ring-white/10">
                  {p.icon}
                </span>
                <span className="max-w-sm leading-relaxed">{p.text}</span>
              </li>
            ))}
          </ul>
        </div>

        <p className="relative text-[11px] text-ink-300">
          Akses dibatasi berdasarkan peran. Tindakan penting tercatat pada audit log.
        </p>
      </section>

      {/* Panel formulir */}
      <section className="flex items-center justify-center px-5 py-12 sm:px-8">
        <div className="w-full max-w-[400px]">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <span className="grid size-10 place-items-center rounded-xl bg-gradient-to-br from-ink-900 to-aqua-600 text-white">
              <Droplets size={20} />
            </span>
            <div>
              <p className="text-sm leading-tight font-semibold text-ink-950">{orgName}</p>
              <p className="text-[10px] tracking-[0.14em] text-ink-400 uppercase">Sistem Informasi Manajemen</p>
            </div>
          </div>

          <h2 className="text-[22px] font-semibold tracking-tight text-ink-950">{title}</h2>
          {description && <p className="mt-1.5 mb-7 text-sm leading-relaxed text-[var(--muted)]">{description}</p>}
          {!description && <div className="mb-7" />}

          <div className="rounded-2xl border border-[var(--border)] bg-white p-6 shadow-[var(--shadow-soft)] sm:p-7">
            {children}
          </div>

          {footer && <div className="mt-6 text-center text-xs text-[var(--muted)]">{footer}</div>}
        </div>
      </section>
    </main>
  );
}
