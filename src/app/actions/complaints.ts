"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { writeAudit } from "@/lib/audit";
import { humanizeError, type ActionState } from "@/lib/action-state";
import { nextComplaintNo } from "@/lib/seq";

const PRIORITIES = ["LOW", "NORMAL", "HIGH", "URGENT"] as const;

const createSchema = z.object({
  customerId: z.string().min(1, "Pelanggan wajib dipilih."),
  category: z.string().trim().min(2, "Kategori wajib dipilih."),
  description: z.string().trim().min(10, "Deskripsi minimal 10 karakter.").max(1000),
  priority: z.enum(PRIORITIES).default("NORMAL"),
  dueAt: z.string().optional().nullable(),
});

export async function createComplaintAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const user = await requirePermission("complaint.write");
    const parsed = createSchema.safeParse({
      customerId: formData.get("customerId"),
      category: formData.get("category"),
      description: formData.get("description"),
      priority: formData.get("priority") || "NORMAL",
      dueAt: formData.get("dueAt"),
    });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };

    const d = parsed.data;
    const dueAt = d.dueAt ? new Date(d.dueAt) : null;
    if (dueAt && Number.isNaN(dueAt.getTime())) return { error: "Target selesai tidak valid." };

    const created = await prisma.$transaction(async (tx) => {
      const ticketNo = await nextComplaintNo(tx);
      const complaint = await tx.complaint.create({
        data: {
          ticketNo,
          customerId: d.customerId,
          category: d.category,
          description: d.description,
          priority: d.priority,
          dueAt,
          status: "NEW",
        },
        select: { id: true, ticketNo: true, customerId: true },
      });
      await tx.complaintEvent.create({
        data: { complaintId: complaint.id, status: "NEW", note: "Pengaduan diterima.", actorId: user.id },
      });
      await tx.notification.create({
        data: {
          customerId: complaint.customerId,
          type: "COMPLAINT_NEW",
          title: `Pengaduan ${complaint.ticketNo} diterima`,
          body: d.description.slice(0, 160),
          link: "/pengaduan",
        },
      });
      return complaint;
    });

    await writeAudit({
      actorId: user.id,
      action: "complaint.create",
      entity: "Complaint",
      entityId: created.id,
      after: { ticketNo: created.ticketNo, category: d.category, priority: d.priority },
    });

    revalidatePath("/pengaduan");
    return { success: `Pengaduan ${created.ticketNo} dicatat.` };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}

const statusSchema = z.object({
  id: z.string().min(1),
  status: z.enum(["NEW", "VERIFIED", "IN_PROGRESS", "WAITING", "RESOLVED", "REJECTED"]),
  note: z.string().trim().max(500).optional().nullable(),
});

export async function updateComplaintStatusAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const user = await requirePermission("complaint.write");
    const parsed = statusSchema.safeParse({
      id: formData.get("id"),
      status: formData.get("status"),
      note: formData.get("note"),
    });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };

    const complaint = await prisma.complaint.findUnique({
      where: { id: parsed.data.id },
      select: { id: true, ticketNo: true, status: true, customerId: true },
    });
    if (!complaint) return { error: "Pengaduan tidak ditemukan." };
    if (complaint.status === parsed.data.status) return { error: "Status sudah sama." };
    if ((complaint.status === "RESOLVED" || complaint.status === "REJECTED") && !parsed.data.note) {
      return { error: "Pengaduan yang sudah ditutup butuh catatan alasan bila dibuka kembali." };
    }

    await prisma.$transaction(async (tx) => {
      await tx.complaint.update({ where: { id: complaint.id }, data: { status: parsed.data.status } });
      await tx.complaintEvent.create({
        data: {
          complaintId: complaint.id,
          status: parsed.data.status,
          note: parsed.data.note?.trim() || null,
          actorId: user.id,
        },
      });
      if (parsed.data.status === "RESOLVED") {
        await tx.notification.create({
          data: {
            customerId: complaint.customerId,
            type: "COMPLAINT_NEW",
            title: `Pengaduan ${complaint.ticketNo} selesai`,
            body: parsed.data.note?.trim() || "Pengaduan Anda sudah ditangani.",
            link: "/pengaduan",
          },
        });
      }
    });

    await writeAudit({
      actorId: user.id,
      action: "complaint.status",
      entity: "Complaint",
      entityId: complaint.id,
      before: { status: complaint.status },
      after: { status: parsed.data.status },
      reason: parsed.data.note ?? undefined,
    });

    revalidatePath("/pengaduan");
    revalidatePath(`/pengaduan/${complaint.id}`);
    return { success: "Status pengaduan diperbarui." };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}

const assignSchema = z.object({ id: z.string().min(1), assigneeId: z.string().min(1, "Petugas wajib dipilih.") });

export async function assignComplaintAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const user = await requirePermission("complaint.assign");
    const parsed = assignSchema.safeParse({ id: formData.get("id"), assigneeId: formData.get("assigneeId") });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };

    const complaint = await prisma.complaint.findUnique({
      where: { id: parsed.data.id },
      select: { id: true, ticketNo: true, assigneeId: true, status: true },
    });
    if (!complaint) return { error: "Pengaduan tidak ditemukan." };
    if (complaint.status === "RESOLVED" || complaint.status === "REJECTED") {
      return { error: "Pengaduan yang sudah ditutup tidak bisa ditugaskan." };
    }

    const assignee = await prisma.user.findUnique({
      where: { id: parsed.data.assigneeId },
      select: { id: true, name: true, status: true },
    });
    if (!assignee || assignee.status !== "ACTIVE") return { error: "Petugas tidak valid atau tidak aktif." };

    await prisma.complaint.update({
      where: { id: complaint.id },
      data: { assigneeId: assignee.id, status: complaint.status === "NEW" ? "VERIFIED" : complaint.status },
    });

    await writeAudit({
      actorId: user.id,
      action: "complaint.assign",
      entity: "Complaint",
      entityId: complaint.id,
      before: { assigneeId: complaint.assigneeId },
      after: { assigneeId: assignee.id },
    });

    revalidatePath("/pengaduan");
    return { success: `Pengaduan ${complaint.ticketNo} ditugaskan ke ${assignee.name}.` };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}

export { };

