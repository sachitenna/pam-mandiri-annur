import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePagePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { formatTanggal, formatTanggalWaktu } from "@/lib/money";
import { Badge, Card, PageHeader } from "@/components/ui";
import { AssignForm, StatusForm } from "../forms";

export const metadata: Metadata = { title: "Detail Pengaduan" };

const STATUS_LABEL: Record<string, string> = {
  NEW: "Baru", VERIFIED: "Terverifikasi", IN_PROGRESS: "Dikerjakan",
  WAITING: "Menunggu", RESOLVED: "Selesai", REJECTED: "Ditolak",
};
const STATUS_TONE: Record<string, "neutral" | "info" | "warn" | "ok" | "bad"> = {
  NEW: "warn", VERIFIED: "info", IN_PROGRESS: "info", WAITING: "warn", RESOLVED: "ok", REJECTED: "neutral",
};

export default async function ComplaintDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePagePermission("complaint.read");
  const { id } = await params;

  const [complaint, officers] = await Promise.all([
    prisma.complaint.findUnique({
      where: { id },
      include: {
        customer: { select: { id: true, customerNo: true, name: true, phone: true, address: true } },
        assignee: { select: { name: true, role: true } },
        events: { orderBy: { createdAt: "desc" } },
      },
    }),
    prisma.user.findMany({
      where: { status: "ACTIVE", role: { in: ["TECHNICIAN", "SUPERVISOR", "ADMIN", "SUPER_ADMIN"] } },
      orderBy: { name: "asc" },
      select: { id: true, name: true, role: true },
    }),
  ]);

  if (!complaint) notFound();

  const canWrite = hasPermission(user.role, "complaint.write");
  const canAssign = hasPermission(user.role, "complaint.assign");
  const closed = complaint.status === "RESOLVED" || complaint.status === "REJECTED";

  return (
    <>
      <PageHeader
        title={`Pengaduan ${complaint.ticketNo}`}
        description={`${complaint.customer.name} · ${complaint.category}`}
        action={
          <Link href="/pengaduan" className="text-sm font-medium text-aqua-600 underline-offset-2 transition-colors hover:text-aqua-700 hover:underline">
            ← Daftar pengaduan
          </Link>
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2" title="Isi pengaduan">
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <Badge tone={STATUS_TONE[complaint.status]}>{STATUS_LABEL[complaint.status]}</Badge>
            <Badge tone="neutral">Prioritas: {complaint.priority}</Badge>
            <span className="text-xs text-[var(--muted)]">Dibuat {formatTanggalWaktu(complaint.createdAt)}</span>
          </div>
          <p className="whitespace-pre-line text-sm">{complaint.description}</p>
          {complaint.dueAt && (
            <p className="mt-3 text-xs text-[var(--muted)]">Target selesai: {formatTanggal(complaint.dueAt)}</p>
          )}

          <div className="mt-5 border-t pt-4">
            <h4 className="mb-3 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">Riwayat</h4>
            <ol className="space-y-3">
              {complaint.events.map((ev) => (
                <li key={ev.id} className="flex gap-3">
                  <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-aqua-500" />
                  <div>
                    <p className="text-sm">
                      {STATUS_LABEL[ev.status] ?? ev.status}
                      <span className="ml-2 text-[11px] text-[var(--muted)]">{formatTanggalWaktu(ev.createdAt)}</span>
                    </p>
                    {ev.note && <p className="text-xs text-[var(--muted)]">{ev.note}</p>}
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </Card>

        <div className="space-y-4">
          <Card title="Pelanggan">
            <Link href={`/pelanggan/${complaint.customer.id}`} className="text-sm font-medium text-aqua-600 underline-offset-2 transition-colors hover:text-aqua-700 hover:underline">
              {complaint.customer.name}
            </Link>
            <p className="text-xs text-[var(--muted)]">{complaint.customer.customerNo}</p>
            <p className="mt-2 text-xs">{complaint.customer.address}</p>
            {complaint.customer.phone && <p className="text-xs text-[var(--muted)]">{complaint.customer.phone}</p>}
          </Card>

          <Card title="Penugasan">
            <p className="mb-2 text-sm">
              Petugas: <span className="font-medium">{complaint.assignee?.name ?? "belum ditugaskan"}</span>
            </p>
            {canAssign && !closed && (
              <AssignForm
                id={complaint.id}
                officers={officers.map((o) => ({ value: o.id, label: `${o.name} · ${o.role}` }))}
              />
            )}
          </Card>

          {canWrite && (
            <Card title="Ubah status">
              <StatusForm id={complaint.id} current={complaint.status} />
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
