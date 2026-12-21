import type { Metadata } from "next";
import Link from "next/link";
import { requirePagePermission } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { formatTanggalWaktu } from "@/lib/money";
import { Card, Empty, PageHeader, Table, Td, Th, inputClass } from "@/components/ui";

export const metadata: Metadata = { title: "Audit Log" };

const ACTION_LABEL: Record<string, string> = {
  "customer.create": "Tambah pelanggan",
  "customer.update": "Ubah pelanggan",
  "customer.archive": "Arsipkan pelanggan",
  "tariff.create": "Buat tarif",
  "tariff.update": "Ubah tarif",
  "period.create": "Buat periode",
  "period.close": "Tutup periode",
  "reading.create": "Catat meter",
  "reading.approve": "Setujui pencatatan",
  "reading.reject": "Tolak pencatatan",
  "invoice.generate": "Terbitkan tagihan",
  "invoice.cancel": "Batalkan tagihan",
  "payment.create": "Catat pembayaran",
  "payment.void": "Batalkan pembayaran",
  "expense.create": "Catat pengeluaran",
  "complaint.create": "Buat pengaduan",
  "complaint.status": "Ubah status pengaduan",
  "complaint.assign": "Tugaskan pengaduan",
  "workorder.create": "Buat pekerjaan",
  "workorder.status": "Ubah status pekerjaan",
  "workorder.material": "Pakai material",
  "inventory.in": "Stok masuk",
  "inventory.out": "Stok keluar",
  "inventory.adjust": "Penyesuaian stok",
  "settings.update": "Ubah pengaturan",
  "employee.create": "Tambah pekerja",
  "employee.update": "Ubah pekerja",
  "user.create": "Buat pengguna",
  "user.update": "Ubah pengguna",
};

export default async function AuditLogPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; entity?: string; page?: string }>;
}) {
  await requirePagePermission("audit.read");
  const sp = await searchParams;
  const q = (sp.q ?? "").trim();
  const entity = (sp.entity ?? "").trim();
  const page = Math.max(1, Number.parseInt(sp.page ?? "1", 10) || 1);
  const pageSize = 50;

  const where = {
    ...(entity ? { entity } : {}),
    ...(q
      ? {
          OR: [
            { action: { contains: q, mode: "insensitive" as const } },
            { entity: { contains: q, mode: "insensitive" as const } },
            { entityId: { contains: q, mode: "insensitive" as const } },
            { actor: { name: { contains: q, mode: "insensitive" as const } } },
          ],
        }
      : {}),
  };

  const [rows, total, entities] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { actor: { select: { name: true, role: true } } },
    }),
    prisma.auditLog.count({ where }),
    prisma.auditLog.groupBy({ by: ["entity"], _count: true, orderBy: { _count: { entity: "desc" } } }),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <>
      <PageHeader title="Audit Log" description={`${total} catatan aktivitas. Jejak ini tidak dapat diubah dari aplikasi.`} />

      <Card>
        <form className="mb-3 flex flex-wrap gap-2">
          <input name="q" defaultValue={q} placeholder="Cari aksi, entitas, atau pelaku…" className={`${inputClass} max-w-sm flex-1`} />
          <select name="entity" defaultValue={entity} className={`${inputClass} w-48`}>
            <option value="">Semua entitas</option>
            {entities.map((e) => (
              <option key={e.entity} value={e.entity}>
                {e.entity} ({e._count})
              </option>
            ))}
          </select>
          <button type="submit" className="inline-flex items-center justify-center gap-2 inline-flex min-h-11 items-center justify-center rounded-xl border border-[var(--border-strong)] bg-white px-3.5 py-2 text-sm font-medium whitespace-nowrap text-ink-800 shadow-[0_1px_2px_rgba(18,59,80,0.05)] transition hover:border-ink-300 hover:bg-ink-50 disabled:opacity-55">
            Cari
          </button>
        </form>

        {rows.length === 0 ? (
          <Empty title="Belum ada catatan" hint="Setiap perubahan data penting akan tercatat di sini." />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Waktu</Th>
                <Th>Pelaku</Th>
                <Th>Aksi</Th>
                <Th>Entitas</Th>
                <Th>Alasan / detail</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((log) => (
                <tr key={log.id} className="align-top">
                  <Td className="text-xs whitespace-nowrap">{formatTanggalWaktu(log.createdAt)}</Td>
                  <Td className="text-xs">
                    {log.actor ? (
                      <>
                        <span className="block font-medium">{log.actor.name}</span>
                        <span className="text-[11px] text-[var(--muted)]">{log.actor.role}</span>
                      </>
                    ) : (
                      "sistem"
                    )}
                  </Td>
                  <Td className="text-xs">{ACTION_LABEL[log.action] ?? log.action}</Td>
                  <Td className="text-xs">
                    {log.entity}
                    {log.entityId && <span className="block font-mono text-[10px] text-[var(--muted)]">{log.entityId}</span>}
                  </Td>
                  <Td className="max-w-md">
                    {log.reason && <p className="text-xs">{log.reason}</p>}
                    {log.after != null && (
                      <pre className="mt-1 max-h-24 overflow-auto rounded bg-ink-50 p-1.5 text-[10px] text-[var(--muted)]">
                        {JSON.stringify(log.after, null, 0)}
                      </pre>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}

        {totalPages > 1 && (
          <nav className="mt-4 flex items-center justify-between text-xs text-[var(--muted)]">
            <span>
              Halaman {page} dari {totalPages}
            </span>
            <div className="flex gap-2">
              {page > 1 && (
                <Link
                  href={{ pathname: "/audit-log", query: { ...(q ? { q } : {}), ...(entity ? { entity } : {}), page: page - 1 } }}
                  className="inline-flex min-h-10 items-center rounded-lg border border-[var(--border-strong)] bg-white px-2.5 py-1.5 font-medium text-ink-700 transition hover:border-ink-300 hover:bg-ink-50"
                >
                  Sebelumnya
                </Link>
              )}
              {page < totalPages && (
                <Link
                  href={{ pathname: "/audit-log", query: { ...(q ? { q } : {}), ...(entity ? { entity } : {}), page: page + 1 } }}
                  className="inline-flex min-h-10 items-center rounded-lg border border-[var(--border-strong)] bg-white px-2.5 py-1.5 font-medium text-ink-700 transition hover:border-ink-300 hover:bg-ink-50"
                >
                  Berikutnya
                </Link>
              )}
            </div>
          </nav>
        )}
      </Card>
    </>
  );
}
