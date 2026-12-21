import type { Metadata } from "next";
import Link from "next/link";
import { requirePagePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { formatTanggal, formatTanggalWaktu } from "@/lib/money";
import { Badge, Card, Empty, PageHeader, Table, Td, Th, inputClass } from "@/components/ui";
import { AssignForm, ComplaintForm, StatusForm } from "./forms";

export const metadata: Metadata = { title: "Pengaduan" };

const STATUS_LABEL: Record<string, string> = {
  NEW: "Baru",
  VERIFIED: "Terverifikasi",
  IN_PROGRESS: "Dikerjakan",
  WAITING: "Menunggu",
  RESOLVED: "Selesai",
  REJECTED: "Ditolak",
};
const STATUS_TONE: Record<string, "neutral" | "info" | "warn" | "ok" | "bad"> = {
  NEW: "warn",
  VERIFIED: "info",
  IN_PROGRESS: "info",
  WAITING: "warn",
  RESOLVED: "ok",
  REJECTED: "neutral",
};
const PRIORITY_LABEL: Record<string, string> = { LOW: "Rendah", NORMAL: "Normal", HIGH: "Tinggi", URGENT: "Mendesak" };

export default async function ComplaintPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; q?: string }>;
}) {
  const user = await requirePagePermission("complaint.read");
  const sp = await searchParams;
  const q = (sp.q ?? "").trim();
  const status = sp.status && sp.status in STATUS_LABEL ? sp.status : undefined;

  const where = {
    ...(status ? { status: status as never } : {}),
    ...(q
      ? {
          OR: [
            { ticketNo: { contains: q, mode: "insensitive" as const } },
            { customer: { name: { contains: q, mode: "insensitive" as const } } },
            { description: { contains: q, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };

  const [rows, counts, customers, officers] = await Promise.all([
    prisma.complaint.findMany({
      where,
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
      take: 100,
      include: {
        customer: { select: { id: true, customerNo: true, name: true } },
        assignee: { select: { name: true } },
        events: { orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } },
      },
    }),
    prisma.complaint.groupBy({ by: ["status"], _count: true }),
    prisma.customer.findMany({
      where: { status: { in: ["ACTIVE", "SUSPENDED"] } },
      orderBy: { name: "asc" },
      take: 500,
      select: { id: true, name: true, customerNo: true },
    }),
    prisma.user.findMany({
      where: { status: "ACTIVE", role: { in: ["TECHNICIAN", "SUPERVISOR", "ADMIN", "SUPER_ADMIN"] } },
      orderBy: { name: "asc" },
      select: { id: true, name: true, role: true },
    }),
  ]);

  const canWrite = hasPermission(user.role, "complaint.write");
  const canAssign = hasPermission(user.role, "complaint.assign");
  const open = counts.filter((c) => c.status !== "RESOLVED" && c.status !== "REJECTED").reduce((s, c) => s + c._count, 0);

  return (
    <>
      <PageHeader
        title="Pengaduan"
        description={`${open} pengaduan belum selesai.`}
        action={canWrite ? <ComplaintForm customers={customers.map((c) => ({ value: c.id, label: `${c.name} · ${c.customerNo}` }))} /> : null}
      />

      <Card>
        <form className="mb-3 flex flex-wrap gap-2">
          <input name="q" defaultValue={q} placeholder="Cari tiket, pelanggan, atau isi pengaduan…" className={`${inputClass} max-w-sm flex-1`} />
          <select name="status" defaultValue={status ?? ""} className={`${inputClass} w-44`}>
            <option value="">Semua status</option>
            {Object.entries(STATUS_LABEL).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
          <button type="submit" className="inline-flex items-center justify-center gap-2 inline-flex min-h-11 items-center justify-center rounded-xl border border-[var(--border-strong)] bg-white px-3.5 py-2 text-sm font-medium whitespace-nowrap text-ink-800 shadow-[0_1px_2px_rgba(18,59,80,0.05)] transition hover:border-ink-300 hover:bg-ink-50 disabled:opacity-55">
            Cari
          </button>
        </form>

        {rows.length === 0 ? (
          <Empty title="Tidak ada pengaduan" hint="Pengaduan dari pelanggan atau petugas akan tampil di sini." />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Tiket</Th>
                <Th>Pelanggan</Th>
                <Th>Masalah</Th>
                <Th>Prioritas</Th>
                <Th>Petugas</Th>
                <Th>Status</Th>
                <Th>Diperbarui</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id} className="align-top">
                  <Td className="font-mono text-xs">
                    <Link href={`/pengaduan/${c.id}`} className="font-medium text-aqua-600 underline-offset-2 transition-colors hover:text-aqua-700 hover:underline">
                      {c.ticketNo}
                    </Link>
                    <span className="mt-0.5 block text-[11px] text-[var(--muted)]">{formatTanggal(c.createdAt)}</span>
                  </Td>
                  <Td>
                    <span className="block text-sm font-medium">{c.customer.name}</span>
                    <span className="text-[11px] text-[var(--muted)]">{c.customer.customerNo}</span>
                  </Td>
                  <Td className="max-w-xs">
                    <span className="block text-xs font-medium">{c.category}</span>
                    <span className="line-clamp-2 text-[11px] text-[var(--muted)]">{c.description}</span>
                  </Td>
                  <Td className="text-xs">{PRIORITY_LABEL[c.priority] ?? c.priority}</Td>
                  <Td className="text-xs">{c.assignee?.name ?? "—"}</Td>
                  <Td>
                    <Badge tone={STATUS_TONE[c.status]}>{STATUS_LABEL[c.status]}</Badge>
                  </Td>
                  <Td className="text-xs">{formatTanggalWaktu(c.events[0]?.createdAt ?? c.updatedAt)}</Td>
                  <Td className="space-y-1 text-right whitespace-nowrap">
                    {canWrite && c.status !== "RESOLVED" && c.status !== "REJECTED" && <StatusForm id={c.id} current={c.status} />}
                    {canAssign && c.status !== "RESOLVED" && c.status !== "REJECTED" && (
                      <AssignForm
                        id={c.id}
                        officers={officers.map((o) => ({ value: o.id, label: `${o.name} · ${o.role}` }))}
                      />
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
