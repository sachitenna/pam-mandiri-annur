"use client";

import { useActionState } from "react";
import { setupAdminAction, type ActionState } from "@/app/actions/auth";
import { Field, FormMessage, SubmitButton } from "@/components/form";

const initial: ActionState = {};

export function SetupForm() {
  const [state, action] = useActionState(setupAdminAction, initial);
  return (
    <form action={action} className="space-y-4">
      <FormMessage error={state.error} />
      <Field label="Nama lengkap" name="name" required placeholder="Nama administrator" />
      <Field label="Email" name="email" type="email" required placeholder="admin@contoh.id" />
      <Field
        label="Password"
        name="password"
        type="password"
        required
        hint="Minimal 10 karakter, memuat huruf besar, huruf kecil, dan angka."
      />
      <Field label="Ulangi password" name="confirm" type="password" required />
      <SubmitButton className="w-full bg-aqua-600 text-white hover:bg-aqua-500">
        Buat akun administrator
      </SubmitButton>
    </form>
  );
}
