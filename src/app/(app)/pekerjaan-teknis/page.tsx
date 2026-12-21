import type { Metadata } from "next";
import Link from "next/link";
import { requirePagePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { formatRupiah, formatTanggal } from "@/lib/money";
import { Badge, Card, Empty, PageHeader, Table, Td, Th, inputClass } from "@/components/ui";
import { WorkOrderForm } from "./forms";

export const metadata: Metadata = { title: "Pekerjaan Teknis" };

const STATUS_LABEL: Record<string, string> = {
  DRAFT: "Draf", ASSIGNED: "Ditugaskan", IN_PROGRESS: "Dikerjakan", COMPLETED: "Selesai", CANCELLED: "Dibatalkan",
};
const STATUS_TONE: Record<string, "neutral" | "info" | "warn" | "ok" | "bad"> = {
  DRAFT: "neutral", ASSIGNED: "warn", IN_PROGRESS: "info", COMPLETED: "ok", CANCELLED: "neutral",
};

export default async function WorkOrderPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; q?: string }>;
}) {
  const user = await requirePagePermission("workorder.read");
  const sp = await searchParams;
  const q = (sp.q ?? "").trim();
  const status = sp.status && sp.status in STATUS_LABEL ? sp.status : undefined;

  const where = {
    ...(status ? { status: status as never } : {}),
    ...(q
      ? {
          OR: [
            { workNo: { contains: q, mode: "insensitive" as const } },
            { description: { contains: q, mode: "insensitive" as const } },
            { customer: { name: { contains: q, mode: "insensitive" as const } } },
          ],
        }
      : {}),
  };

  const [rows, customers, officers] = await Promise.all([
    prisma.workOrder.findMany({
      where,
      orderBy: [{ createdAt: "desc" }],
      take: 100,
      include: {
        customer: { select: { name: true, customerNo: true } },
        assignee: { select: { name: true } },
        _count: { select: { materials: true } },
      },
    }),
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

  const canWrite = hasPermission(user.role, "workorder.write");

  return (
    <>
      <PageHeader
        title="Pekerjaan Teknis"
        description="Work order untuk perbaikan, pemasangan, dan pemeliharaan jaringan."
        action={
          canWrite ? (
            <WorkOrderForm
              customers={customers.map((c) => ({ value: c.id, label: `${c.name} · ${c.customerNo}` }))}
              officers={officers.map((o) => ({ value: o.id, label: `${o.name} · ${o.role}` }))}
            />
          ) : null
        }
      />

      <Card>
        <form className="mb-3 flex flex-wrap gap-2">
          <input name="q" defaultValue={q} placeholder="Cari nomor pekerjaan atau pelanggan…" className={`${inputClass} max-w-sm flex-1`} />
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
          <Empty title="Belum ada pekerjaan" hint="Buat work order lewat tombol di atas." />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Nomor</Th>
                <Th>Jenis</Th>
                <Th>Pelanggan / lokasi</Th>
                <Th>Petugas</Th>
                <Th>Jadwal</Th>
                <Th className="text-right">Biaya</Th>
                <Th>Status</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {rows.map((w) => (
                <tr key={w.id} className="align-top">
                  <Td className="font-mono text-xs">
                    <Link href={`/pekerjaan-teknis/${w.id}`} className="font-medium text-aqua-600 underline-offset-2 transition-colors hover:text-aqua-700 hover:underline">
                      {w.workNo}
                    </Link>
                    <span className="mt-0.5 block text-[11px] text-[var(--muted)]">{formatTanggal(w.createdAt)}</span>
                  </Td>
                  <Td className="text-sm">{w.type}</Td>
                  <Td>
                    <span className="block text-sm">{w.customer?.name ?? "—"}</span>
                    <span className="text-[11px] text-[var(--muted)]">{w.location ?? ""}</span>
                  </Td>
                  <Td className="text-xs">{w.assignee?.name ?? "—"}</Td>
                  <Td className="text-xs">{w.scheduledAt ? formatTanggal(w.scheduledAt) : "—"}</Td>
                  <Td className="text-right text-sm">{formatRupiah(w.cost)}</Td>
                  <Td>
                    <Badge tone={STATUS_TONE[w.status]}>{STATUS_LABEL[w.status]}</Badge>
                    {w._count.materials > 0 && (
                      <span className="mt-0.5 block text-[11px] text-[var(--muted)]">{w._count.materials} material</span>
                    )}
                  </Td>
                  <Td className="text-right">
                    <Link href={`/pekerjaan-teknis/${w.id}`} className="text-xs font-medium text-aqua-600 underline-offset-2 transition-colors hover:text-aqua-700 hover:underline">
                      Detail
                    </Link>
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
