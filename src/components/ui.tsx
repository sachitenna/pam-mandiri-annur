import Link from "next/link";
import type { ReactNode } from "react";
import { TableAutoCards } from "./table-cards";

/* ============================================================================
   Pustaka komponen bersama — dipakai seluruh halaman aplikasi.
   API lama dipertahankan agar modul yang sudah berfungsi tidak rusak.
   ========================================================================== */

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(" ");
}

/* ---------------------------------------------------------------- Card ---- */
export function Card({
  children,
  className,
  title,
  action,
  description,
  icon,
  padded = true,
}: {
  children?: ReactNode;
  className?: string;
  title?: ReactNode;
  action?: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
  padded?: boolean;
}) {
  return (
    <section
      className={cx(
        "min-w-0 rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-soft)]",
        className
      )}
    >
      {(title || action) && (
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border)] px-4 py-4 sm:px-5">
          <div className="flex min-w-0 items-start gap-3">
            {icon && (
              <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-ink-50 text-ink-600">
                {icon}
              </span>
            )}
            <div className="min-w-0">
              {title && <h2 className="truncate text-[15px] font-semibold text-ink-950">{title}</h2>}
              {description && (
                <p className="mt-0.5 text-xs leading-relaxed text-[var(--muted)]">{description}</p>
              )}
            </div>
          </div>
          {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
        </header>
      )}
      <div className={padded ? "p-4 sm:p-5" : undefined}>{children}</div>
    </section>
  );
}

/* --------------------------------------------------------- Page header ---- */
export function PageHeader({
  title,
  description,
  action,
  eyebrow,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  eyebrow?: string;
}) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-4 sm:mb-6">
      <div className="min-w-0">
        {eyebrow && (
          <p className="mb-1 text-[11px] font-semibold tracking-[0.14em] text-aqua-600 uppercase">
            {eyebrow}
          </p>
        )}
        <h1 className="text-[22px] leading-tight font-semibold tracking-tight text-ink-950 sm:text-2xl">
          {title}
        </h1>
        {description && (
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-[var(--muted)]">{description}</p>
        )}
      </div>
      {action && (
        <div className="flex w-full flex-wrap items-center gap-2 max-sm:[&>*]:flex-1 max-sm:[&>*]:justify-center sm:w-auto">
          {action}
        </div>
      )}
    </div>
  );
}

/* --------------------------------------------------------------- Badge ---- */
const badgeTone = {
  neutral: "bg-ink-100 text-ink-700 ring-ink-200",
  ok: "bg-ok-100 text-ok-600 ring-ok-600/20",
  warn: "bg-warn-100 text-warn-600 ring-warn-500/25",
  bad: "bg-bad-100 text-bad-600 ring-bad-500/25",
  info: "bg-info-100 text-info-600 ring-info-500/25",
} as const;

const badgeDot = {
  neutral: "bg-ink-400",
  ok: "bg-ok-600",
  warn: "bg-warn-500",
  bad: "bg-bad-500",
  info: "bg-info-500",
} as const;

export function Badge({
  children,
  tone = "neutral",
  dot = true,
}: {
  children: ReactNode;
  tone?: keyof typeof badgeTone;
  dot?: boolean;
}) {
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium whitespace-nowrap ring-1 ring-inset",
        badgeTone[tone]
      )}
    >
      {dot && <span className={cx("size-1.5 rounded-full", badgeDot[tone])} />}
      {children}
    </span>
  );
}

/* ---------------------------------------------------------------- Stat ---- */
const statTone = {
  neutral: { chip: "bg-ink-100 text-ink-600", bar: "bg-ink-300" },
  ok: { chip: "bg-ok-100 text-ok-600", bar: "bg-ok-600" },
  warn: { chip: "bg-warn-100 text-warn-600", bar: "bg-warn-500" },
  bad: { chip: "bg-bad-100 text-bad-600", bar: "bg-bad-500" },
  info: { chip: "bg-info-100 text-info-600", bar: "bg-info-500" },
} as const;

export function Stat({
  label,
  value,
  hint,
  tone = "neutral",
  href,
  icon,
  trend,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: keyof typeof badgeTone;
  href?: string;
  icon?: ReactNode;
  trend?: ReactNode;
}) {
  const t = statTone[tone];
  const body = (
    <div className="group relative h-full overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-soft)] transition duration-200 hover:-translate-y-0.5 hover:border-ink-200 hover:shadow-[var(--shadow-lift)] sm:p-5">
      <span className={cx("absolute inset-x-0 top-0 h-0.5 opacity-70", t.bar)} aria-hidden />
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-medium tracking-wide text-[var(--muted)]">{label}</p>
        {icon && (
          <span className={cx("grid size-9 shrink-0 place-items-center rounded-xl", t.chip)}>
            {icon}
          </span>
        )}
      </div>
      <p className="tabular mt-2.5 text-xl leading-tight font-semibold tracking-tight text-ink-950 sm:text-[22px]">
        {value}
      </p>
      <div className="mt-1 flex items-center gap-2">
        {hint && <p className="text-[11px] text-[var(--muted)]">{hint}</p>}
        {trend}
      </div>
    </div>
  );
  return href ? (
    <Link href={href} className="block h-full focus-visible:rounded-2xl">
      {body}
    </Link>
  ) : (
    body
  );
}

/* --------------------------------------------------------------- Empty ---- */
export function Empty({
  title,
  hint,
  icon,
  action,
}: {
  title: string;
  hint?: string;
  icon?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border-strong)] bg-ink-50/40 px-6 py-12 text-center">
      <span className="mb-3 grid size-12 place-items-center rounded-2xl bg-white text-ink-400 shadow-[var(--shadow-soft)]">
        {icon ?? (
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
            <path d="M3 7.5A2.5 2.5 0 0 1 5.5 5h13A2.5 2.5 0 0 1 21 7.5v9A2.5 2.5 0 0 1 18.5 19h-13A2.5 2.5 0 0 1 3 16.5z" />
            <path d="M3 10h18" strokeDasharray="3 3" />
          </svg>
        )}
      </span>
      <p className="text-sm font-semibold text-ink-900">{title}</p>
      {hint && <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-[var(--muted)]">{hint}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/* --------------------------------------------------------------- Table ---- */
export function Table({ children, className }: { children: ReactNode; className?: string }) {
  return (
    // `table-cards` mengubah tabel menjadi daftar kartu di bawah breakpoint md
    // (lihat globals.css); di desktop tetap tabel biasa.
    <div className="table-cards w-full max-w-full overflow-x-auto overscroll-x-contain">
      <TableAutoCards>
        <table className={cx("w-full min-w-[640px] border-collapse text-sm", className)}>{children}</table>
      </TableAutoCards>
    </div>
  );
}

export function Th({ children, className }: { children?: ReactNode; className?: string }) {
  return (
    <th
      className={cx(
        "border-y border-[var(--border)] bg-ink-50/80 px-3 py-2.5 text-left text-[11px] font-semibold tracking-[0.06em] whitespace-nowrap text-ink-500 uppercase first:rounded-l-lg last:rounded-r-lg",
        className
      )}
    >
      {children}
    </th>
  );
}

export function Td({ children, className }: { children?: ReactNode; className?: string }) {
  return (
    <td
      className={cx(
        "border-b border-[var(--border)] px-3 py-3 align-middle text-ink-900 transition-colors",
        className
      )}
    >
      {children}
    </td>
  );
}

/* -------------------------------------------------------------- Notice ---- */
export function Notice({
  tone = "info",
  children,
  title,
}: {
  tone?: "info" | "warn" | "bad" | "ok";
  children: ReactNode;
  title?: string;
}) {
  const map = {
    info: "border-info-500/25 bg-info-100/60 text-ink-800",
    warn: "border-warn-500/30 bg-warn-100/70 text-warn-600",
    bad: "border-bad-500/25 bg-bad-100/70 text-bad-600",
    ok: "border-ok-600/20 bg-ok-100/70 text-ok-600",
  } as const;
  return (
    <div className={cx("rounded-xl border px-3.5 py-3 text-sm leading-relaxed", map[tone])}>
      {title && <p className="mb-0.5 font-semibold">{title}</p>}
      {children}
    </div>
  );
}

/* -------------------------------------------------------------- Skeleton -- */
export function Skeleton({ className }: { className?: string }) {
  return <div className={cx("skeleton h-4 w-full", className)} aria-hidden />;
}

/* ------------------------------------------------------------ Form bits ---- */
export const inputClass =
  "min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-white px-3 py-2 text-base text-ink-900 shadow-[inset_0_1px_1px_rgba(18,59,80,0.03)] transition placeholder:text-ink-400 hover:border-ink-300 focus:border-aqua-500 focus:ring-3 focus:ring-aqua-100 focus:outline-none disabled:cursor-not-allowed disabled:bg-ink-50 disabled:text-[var(--muted)] read-only:bg-ink-50 sm:min-h-0 sm:text-sm";

export const labelClass = "mb-1.5 block text-[13px] font-medium text-ink-700";

/* ------------------------------------------------------------- Buttons ---- */
export const btn =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-3.5 py-2 text-sm font-medium whitespace-nowrap transition duration-150 select-none disabled:pointer-events-none disabled:opacity-55 active:translate-y-px sm:min-h-0";

export const btnPrimary = cx(
  btn,
  "bg-aqua-600 text-white shadow-[0_1px_2px_rgba(18,59,80,0.12)] hover:bg-aqua-700 focus-visible:outline-aqua-600"
);

export const btnSecondary = cx(
  btn,
  "border border-[var(--border-strong)] bg-white text-ink-800 shadow-[0_1px_2px_rgba(18,59,80,0.05)] hover:border-ink-300 hover:bg-ink-50"
);

/** Alias lama untuk tombol netral (banyak dipakai modul yang sudah ada). */
export const btnGhost = btnSecondary;

export const btnOutline = cx(btn, "border border-ink-600/40 bg-transparent text-ink-600 hover:bg-ink-50");

export const btnDanger = cx(
  btn,
  "border border-bad-500/30 bg-bad-100 text-bad-600 hover:border-bad-500/50 hover:bg-bad-100/70"
);

export const btnDangerSolid = cx(btn, "bg-bad-500 text-white shadow-sm hover:bg-bad-600");

export const btnIcon =
  "inline-grid size-10 place-items-center rounded-xl border border-[var(--border-strong)] bg-white text-ink-600 transition hover:border-ink-300 hover:bg-ink-50 hover:text-ink-900 disabled:opacity-50 sm:size-9";

/* --------------------------------------------------------------- Misc ----- */
export function Divider({ className }: { className?: string }) {
  return <hr className={cx("border-t border-[var(--border)]", className)} />;
}

export function SectionTitle({ children, hint }: { children: ReactNode; hint?: string }) {
  return (
    <div className="mb-3">
      <h3 className="text-sm font-semibold text-ink-900">{children}</h3>
      {hint && <p className="mt-0.5 text-xs text-[var(--muted)]">{hint}</p>}
    </div>
  );
}
