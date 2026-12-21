"use client";

import { useFormStatus } from "react-dom";
import { useState, type ReactNode } from "react";
import { Check, ChevronDown, Eye, EyeOff, Loader2 } from "lucide-react";
import { btnDanger, btnGhost, btnPrimary, cx, inputClass, labelClass } from "./ui";

/* ============================================================================
   Komponen form bersama. Semua tetap memakai Server Action yang sudah ada.
   ========================================================================== */

export function SubmitButton({
  children,
  className,
  pendingText,
  variant = "primary",
  confirm,
  disabled,
}: {
  children: ReactNode;
  className?: string;
  pendingText?: string;
  variant?: "primary" | "ghost" | "danger";
  confirm?: string;
  disabled?: boolean;
}) {
  const { pending } = useFormStatus();
  const base = variant === "danger" ? btnDanger : variant === "ghost" ? btnGhost : btnPrimary;
  return (
    <button
      type="submit"
      disabled={pending || disabled}
      onClick={
        confirm
          ? (e) => {
              if (!window.confirm(confirm)) e.preventDefault();
            }
          : undefined
      }
      className={cx(base, "relative", className)}
    >
      {pending && <Loader2 size={15} className="animate-spin" aria-hidden />}
      {pending ? (pendingText ?? "Memproses…") : children}
    </button>
  );
}

function fieldWrap({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className={labelClass}>{label}</span>
      {children}
      {error ? (
        <span className="mt-1 block text-[11px] font-medium text-bad-600">{error}</span>
      ) : (
        hint && <span className="mt-1 block text-[11px] text-[var(--muted)]">{hint}</span>
      )}
    </label>
  );
}

export function Field({
  label,
  name,
  type = "text",
  defaultValue,
  placeholder,
  required,
  hint,
  step,
  min,
  max,
  readOnly,
  value,
  autoComplete,
  icon,
}: {
  label: string;
  name: string;
  type?: string;
  defaultValue?: string | number;
  placeholder?: string;
  required?: boolean;
  hint?: string;
  step?: string;
  min?: string | number;
  max?: string | number;
  readOnly?: boolean;
  value?: string | number;
  autoComplete?: string;
  icon?: ReactNode;
}) {
  return fieldWrap({
    label,
    hint,
    children: (
      <div className="relative">
        {icon && (
          <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-400">
            {icon}
          </span>
        )}
        <input
          name={name}
          type={type}
          defaultValue={defaultValue}
          value={value}
          placeholder={placeholder}
          required={required}
          step={step}
          min={min}
          max={max}
          readOnly={readOnly}
          autoComplete={autoComplete}
          className={cx(inputClass, icon ? "pl-9" : undefined)}
        />
      </div>
    ),
  });
}

export function PasswordField({
  label,
  name,
  placeholder,
  required,
  hint,
  autoComplete = "current-password",
  icon,
}: {
  label: string;
  name: string;
  placeholder?: string;
  required?: boolean;
  hint?: string;
  autoComplete?: string;
  icon?: ReactNode;
}) {
  const [show, setShow] = useState(false);
  return fieldWrap({
    label,
    hint,
    children: (
      <div className="relative">
        {icon && (
          <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-400">
            {icon}
          </span>
        )}
        <input
          name={name}
          type={show ? "text" : "password"}
          placeholder={placeholder}
          required={required}
          autoComplete={autoComplete}
          className={cx(inputClass, icon ? "pl-9" : undefined, "pr-10")}
        />
        <button
          type="button"
          onClick={() => setShow((v) => !v)}
          aria-label={show ? "Sembunyikan password" : "Tampilkan password"}
          className="absolute top-1/2 right-2 grid size-7 -translate-y-1/2 place-items-center rounded-lg text-ink-400 transition hover:bg-ink-50 hover:text-ink-700"
        >
          {show ? <EyeOff size={15} /> : <Eye size={15} />}
        </button>
      </div>
    ),
  });
}

export function Select({
  label,
  name,
  options,
  defaultValue,
  required,
  hint,
  placeholder,
  className,
}: {
  label: string;
  name: string;
  options: { value: string; label: string }[];
  defaultValue?: string;
  required?: boolean;
  hint?: string;
  placeholder?: string;
  className?: string;
}) {
  return fieldWrap({
    label,
    hint,
    children: (
      <div className="relative">
        <select
          name={name}
          defaultValue={defaultValue}
          required={required}
          className={cx(inputClass, "appearance-none pr-9", className)}
        >
          {placeholder && <option value="">{placeholder}</option>}
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <ChevronDown
          size={15}
          className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-ink-400"
        />
      </div>
    ),
  });
}

export function Textarea({
  label,
  name,
  defaultValue,
  rows = 3,
  required,
  hint,
  placeholder,
  className,
}: {
  label: string;
  name: string;
  defaultValue?: string;
  rows?: number;
  required?: boolean;
  hint?: string;
  placeholder?: string;
  className?: string;
}) {
  return fieldWrap({
    label,
    hint,
    children: (
      <textarea
        name={name}
        rows={rows}
        defaultValue={defaultValue}
        required={required}
        placeholder={placeholder}
        className={cx(inputClass, "resize-y leading-relaxed", className)}
      />
    ),
  });
}

export function Checkbox({
  label,
  name,
  defaultChecked,
  value = "1",
}: {
  label: string;
  name: string;
  defaultChecked?: boolean;
  value?: string;
}) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-[13px] text-ink-700 select-none">
      <input type="checkbox" name={name} value={value} defaultChecked={defaultChecked} className="peer sr-only" />
      <span className="grid size-4 place-items-center rounded-[5px] border border-[var(--border-strong)] bg-white transition peer-checked:border-aqua-600 peer-checked:bg-aqua-600 peer-focus-visible:ring-3 peer-focus-visible:ring-aqua-100">
        <Check size={11} strokeWidth={3} className="text-white opacity-0 peer-checked:opacity-100" />
      </span>
      {label}
    </label>
  );
}

export function FormMessage({ error, success }: { error?: string; success?: string }) {
  if (!error && !success) return null;
  return (
    <div
      role="status"
      className={cx(
        "animate-[var(--animate-fade-in)] rounded-xl border px-3.5 py-2.5 text-sm leading-relaxed",
        error
          ? "border-bad-500/25 bg-bad-100/70 text-bad-600"
          : "border-ok-600/20 bg-ok-100/70 text-ok-600"
      )}
    >
      {error ?? success}
    </div>
  );
}
