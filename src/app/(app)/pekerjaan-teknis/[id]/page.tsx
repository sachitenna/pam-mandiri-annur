import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePagePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { formatRupiah, formatTanggal, formatTanggalWaktu } from "@/lib/money";
import { Badge, Card, Empty, PageHeader, Table, Td, Th } from "@/components/ui";
import { MaterialForm, WorkOrderUpdateForm } from "../forms";

export const metadata: Metadata = { title: "Detail Pekerjaan" };

const STATUS_LABEL: Record<string, string> = {
  DRAFT: "Draf", ASSIGNED: "Ditugaskan", IN_PROGRESS: "Dikerjakan", COMPLETED: "Selesai", CANCELLED: "Dibatalkan",
};
const STATUS_TONE: Record<string, "neutral" | "info" | "warn" | "ok" | "bad"> = {
  DRAFT: "neutral", ASSIGNED: "warn", IN_PROGRESS: "info", COMPLETED: "ok", CANCELLED: "neutral",
};

export default async function WorkOrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePagePermission("workorder.read");
  const { id } = await params;

  const [wo, items] = await Promise.all([
    prisma.workOrder.findUnique({
      where: { id },
      include: {
        customer: { select: { id: true, customerNo: true, name: true, address: true, phone: true } },
        assignee: { select: { name: true, role: true } },
        materials: { include: { item: { select: { code: true, name: true, unit: true } } } },
        invTxns: {
          orderBy: { createdAt: "desc" },
          include: { item: { select: { name: true, unit: true } }, createdBy: { select: { name: true } } },
        },
      },
    }),
    prisma.inventoryItem.findMany({
      where: { active: true, stock: { gt: 0 } },
      orderBy: { name: "asc" },
      select: { id: true, name: true, code: true, stock: true, unit: true },
    }),
  ]);

  if (!wo) notFound();

  const canWrite = hasPermission(user.role, "workorder.write");
  const closed = wo.status === "COMPLETED" || wo.status === "CANCELLED";
  const materialCost = wo.materials.reduce((s, m) => s + m.quantity * m.unitCost, 0);

  return (
    <>
      <PageHeader
        title={`Pekerjaan ${wo.workNo}`}
        description={`${wo.type} · ${formatTanggal(wo.createdAt)}`}
        action={
          <Link href="/pekerjaan-teknis" className="text-sm font-medium text-aqua-600 underline-offset-2 transition-colors hover:text-aqua-700 hover:underline">
            ← Daftar pekerjaan
          </Link>
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card title="Rincian pekerjaan">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <Badge tone={STATUS_TONE[wo.status]}>{STATUS_LABEL[wo.status]}</Badge>
              <Badge tone="neutral">Prioritas: {wo.priority}</Badge>
              <span className="text-xs text-[var(--muted)]">Petugas: {wo.assignee?.name ?? "belum ditugaskan"}</span>
            </div>
            <p className="whitespace-pre-line text-sm">{wo.description}</p>
            <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-[var(--muted)]">Lokasi</dt>
                <dd>{wo.location ?? "—"}</dd>
              </div>
              <div>
                <dt className="text-[var(--muted)]">Jadwal</dt>
                <dd>{wo.scheduledAt ? formatTanggal(wo.scheduledAt) : "—"}</dd>
              </div>
              <div>
                <dt className="text-[var(--muted)]">Biaya tercatat</dt>
                <dd>{formatRupiah(wo.cost)}</dd>
              </div>
              <div>
                <dt className="text-[var(--muted)]">Nilai material</dt>
                <dd>{formatRupiah(materialCost)}</dd>
              </div>
            </dl>
            {wo.completionNote && (
              <p className="mt-3 rounded-lg border bg-ink-50 px-3 py-2 text-xs">Catatan penyelesaian: {wo.completionNote}</p>
            )}
          </Card>

          <Card title="Material terpakai">
            {wo.materials.length === 0 ? (
              <Empty title="Belum ada material tercatat" />
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>Barang</Th>
                    <Th className="text-right">Jumlah</Th>
                    <Th className="text-right">Harga satuan</Th>
                    <Th className="text-right">Subtotal</Th>
                  </tr>
                </thead>
                <tbody>
                  {wo.materials.map((m) => (
                    <tr key={m.id}>
                      <Td className="text-sm">
                        {m.item.name}
                        <span className="ml-1 text-[11px] text-[var(--muted)]">{m.item.code}</span>
                      </Td>
                      <Td className="text-right text-sm">
                        {m.quantity} {m.item.unit}
                      </Td>
                      <Td className="text-right text-sm">{formatRupiah(m.unitCost)}</Td>
                      <Td className="text-right text-sm">{formatRupiah(m.quantity * m.unitCost)}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
            {canWrite && !closed && (
              <div className="mt-3">
                <MaterialForm
                  workOrderId={wo.id}
                  items={items.map((i) => ({ value: i.id, label: `${i.name} (${i.stock} ${i.unit})` }))}
                />
              </div>
            )}
          </Card>

          {wo.invTxns.length > 0 && (
            <Card title="Riwayat pergerakan stok">
              <ul className="space-y-1.5 text-xs">
                {wo.invTxns.map((t) => (
                  <li key={t.id} className="flex justify-between gap-2">
                    <span>
                      {t.type === "OUT" ? "−" : "+"}
                      {t.quantity} {t.item.unit} {t.item.name}
                    </span>
                    <span className="text-[var(--muted)]">
                      sisa {t.stockAfter} · {formatTanggalWaktu(t.createdAt)}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>

        <div className="space-y-4">
          <Card title="Pelanggan">
            {wo.customer ? (
              <>
                <Link href={`/pelanggan/${wo.customer.id}`} className="text-sm font-medium text-aqua-600 underline-offset-2 transition-colors hover:text-aqua-700 hover:underline">
                  {wo.customer.name}
                </Link>
                <p className="text-xs text-[var(--muted)]">{wo.customer.customerNo}</p>
                <p className="mt-2 text-xs">{wo.customer.address}</p>
                {wo.customer.phone && <p className="text-xs text-[var(--muted)]">{wo.customer.phone}</p>}
              </>
            ) : (
              <p className="text-sm text-[var(--muted)]">Tanpa pelanggan</p>
            )}
          </Card>

          {canWrite && !closed && (
            <Card title="Perbarui pekerjaan">
              <WorkOrderUpdateForm id={wo.id} current={wo.status} cost={wo.cost} />
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
