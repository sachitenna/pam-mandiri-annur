"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { humanizeError, type ActionState } from "@/lib/action-state";

export async function markNotificationReadAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const user = await requirePermission("notification.read");
    const id = z.string().min(1).safeParse(formData.get("id"));
    if (!id.success) return { error: "Data tidak valid." };

    const notif = await prisma.notification.findUnique({ where: { id: id.data }, select: { userId: true, readAt: true } });
    if (!notif) return { error: "Notifikasi tidak ditemukan." };
    if (notif.userId && notif.userId !== user.id) return { error: "Notifikasi ini bukan milik Anda." };
    if (notif.readAt) return { success: "Sudah dibaca." };

    await prisma.notification.update({ where: { id: id.data }, data: { readAt: new Date() } });
    revalidatePath("/notifikasi");
    revalidatePath("/", "layout");
    return { success: "Ditandai sudah dibaca." };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}

export async function markAllReadAction(_prev: ActionState, _formData: FormData): Promise<ActionState> {
  try {
    const user = await requirePermission("notification.read");
    // Halaman notifikasi juga menampilkan broadcast (userId: null), jadi ikut ditandai.
    const res = await prisma.notification.updateMany({
      where: { readAt: null, OR: [{ userId: user.id }, { userId: null }] },
      data: { readAt: new Date() },
    });
    revalidatePath("/notifikasi");
    revalidatePath("/", "layout");
    return { success: `${res.count} notifikasi ditandai sudah dibaca.` };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}
