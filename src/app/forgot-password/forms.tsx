"use client";

import { useActionState } from "react";
import Link from "next/link";
import { requestResetAction, resetPasswordAction, type ActionState } from "@/app/actions/auth";
import { Field, FormMessage, SubmitButton } from "@/components/form";

const initial: ActionState = {};

export function ForgotForm() {
  const [state, action] = useActionState(requestResetAction, initial);
  return (
    <form action={action} className="space-y-4">
      <FormMessage error={state.error} success={state.success} />
      <Field label="Email terdaftar" name="email" type="email" required placeholder="nama@contoh.id" />
      <SubmitButton className="w-full bg-aqua-600 text-white hover:bg-aqua-500">
        Minta tautan reset
      </SubmitButton>
      <Link href="/login" className="block text-center text-xs font-medium text-aqua-600 underline-offset-2 transition-colors hover:text-aqua-700 hover:underline">
        Kembali ke halaman masuk
      </Link>
    </form>
  );
}

export function ResetForm({ token }: { token: string }) {
  const [state, action] = useActionState(resetPasswordAction, initial);
  return (
    <form action={action} className="space-y-4">
      <FormMessage error={state.error} success={state.success} />
      <input type="hidden" name="token" value={token} />
      <Field
        label="Password baru"
        name="password"
        type="password"
        required
        hint="Minimal 10 karakter, memuat huruf besar, huruf kecil, dan angka."
      />
      <Field label="Ulangi password baru" name="confirm" type="password" required />
      <SubmitButton className="w-full bg-aqua-600 text-white hover:bg-aqua-500">
        Simpan password baru
      </SubmitButton>
      <Link href="/login" className="block text-center text-xs font-medium text-aqua-600 underline-offset-2 transition-colors hover:text-aqua-700 hover:underline">
        Kembali ke halaman masuk
      </Link>
    </form>
  );
}
