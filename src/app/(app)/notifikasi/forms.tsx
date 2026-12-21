"use client";

import { useActionState } from "react";
import { markAllReadAction, markNotificationReadAction } from "@/app/actions/notifications";
import { emptyAction } from "@/lib/action-state";
import { SubmitButton } from "@/components/form";

export function MarkReadButton({ id }: { id: string }) {
  const [state, action] = useActionState(markNotificationReadAction, emptyAction);
  return (
    <form action={action}>
      <input type="hidden" name="id" value={id} />
      <button type="submit" className="text-[11px] font-medium text-aqua-600 underline-offset-2 transition-colors hover:text-aqua-700 hover:underline">
        Tandai dibaca
      </button>
      {state.error && <span className="ml-1 text-[11px] text-bad-600">{state.error}</span>}
    </form>
  );
}

export function MarkAllReadButton() {
  const [state, action] = useActionState(markAllReadAction, emptyAction);
  return (
    <form action={action}>
      <SubmitButton pendingText="…" variant="ghost">
        Tandai semua dibaca
      </SubmitButton>
      {state.success && <span className="ml-2 text-[11px] text-ok-600">{state.success}</span>}
    </form>
  );
}
