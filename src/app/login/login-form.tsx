"use client";

import { useActionState } from "react";
import Link from "next/link";
import { Mail, LockKeyhole, ArrowRight } from "lucide-react";
import { loginAction, type ActionState } from "@/app/actions/auth";
import { FormMessage, PasswordField, SubmitButton } from "@/components/form";
import { Field } from "@/components/form";

const initial: ActionState = {};

export function LoginForm() {
  const [state, action] = useActionState(loginAction, initial);
  return (
    <form action={action} className="space-y-4">
      <FormMessage error={state.error} />
      <Field
        label="Email"
        name="email"
        type="email"
        required
        placeholder="nama@contoh.id"
        autoComplete="username"
        icon={<Mail size={15} />}
      />
      <PasswordField
        label="Password"
        name="password"
        required
        placeholder="Masukkan password Anda"
        icon={<LockKeyhole size={15} />}
      />
      <div className="flex justify-end pt-0.5">
        <Link
          href="/forgot-password"
          className="text-[13px] font-medium text-aqua-600 transition hover:text-aqua-700"
        >
          Lupa password?
        </Link>
      </div>
      <SubmitButton className="w-full py-2.5">
        Masuk <ArrowRight size={15} />
      </SubmitButton>
      <p className="text-center text-[11px] text-[var(--muted)]">
        Sesi berakhir otomatis setelah 8 jam tidak aktif.
      </p>
    </form>
  );
}
