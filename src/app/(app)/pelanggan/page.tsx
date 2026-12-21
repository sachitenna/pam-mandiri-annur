import type { Metadata } from "next";
import Link from "next/link";
import { requirePagePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { Badge, Card, Empty, PageHeader, Table, Td, Th, inputClass } from "@/components/ui";
import { CreateCustomerForm } from "./forms";

export const metadata: Metadata = { title: "Pelanggan" };

const STATUS_TONE = {
  ACTIVE: "ok",
  INACTIVE: "neutral",
  SUSPENDED: "warn",
  ARCHIVED: "bad",
} as const;

const STATUS_LABEL = {
  ACTIVE: "Aktif",
  INACTIVE: "Nonaktif",
  SUSPENDED: "Diputus",
  ARCHIVED: "Diarsipkan",
} as const;

export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; page?: string }>;
}) {
  const user = await requirePagePermission("customer.read");
  const sp = await searchParams;
  const q = (sp.q ?? "").trim();
  const statusFilter = sp.status && sp.status in STATUS_LABEL ? (sp.status as keyof typeof STATUS_LABEL) : undefined;
  const page = Math.max(1, Number.parseInt(sp.page ?? "1", 10) || 1);
  const pageSize = 20;

  const where = {
    ...(statusFilter ? { status: statusFilter } : {}),
    ...(q
      ? {
          OR: [
            { name: { contains: q, mode: "insensitive" as const } },
            { customerNo: { contains: q, mode: "insensitive" as const } },
            { phone: { contains: q } },
            { address: { contains: q, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };

  const [rows, total, areas, categories, tariffs] = await Promise.all([
    prisma.customer.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        customerNo: true,
        name: true,
        phone: true,
        status: true,
        area: { select: { name: true } },
        category: { select: { name: true } },
        _count: { select: { meters: true } },
      },
    }),
    prisma.customer.count({ where }),
    prisma.serviceArea.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.customerCategory.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.tariffPlan.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const canWrite = hasPermission(user.role, "customer.write");

  return (
    <>
      <PageHeader
        title="Pelanggan"
        description={`${total.toLocaleString("id-ID")} pelanggan terdaftar.`}
        action={
          canWrite ? (
            <CreateCustomerForm
              areas={areas.map((a) => ({ value: a.id, label: a.name }))}
              categories={categories.map((c) => ({ value: c.id, label: c.name }))}
              tariffs={tariffs.map((tp) => ({ value: tp.id, label: tp.name }))}
            />
          ) : null
        }
      />

      <Card>
        <form className="mb-3 flex flex-wrap gap-2">
          <input
            name="q"
            defaultValue={q}
            placeholder="Cari nama, nomor pelanggan, telepon, atau alamat…"
            className={`${inputClass} max-w-sm flex-1`}
          />
          <select name="status" defaultValue={statusFilter ?? ""} className={`${inputClass} w-40`}>
            <option value="">Semua status</option>
            {Object.entries(STATUS_LABEL).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <button type="submit" className="inline-flex items-center justify-center gap-2 inline-flex min-h-11 items-center justify-center rounded-xl border border-[var(--border-strong)] bg-white px-3.5 py-2 text-sm font-medium whitespace-nowrap text-ink-800 shadow-[0_1px_2px_rgba(18,59,80,0.05)] transition hover:border-ink-300 hover:bg-ink-50 disabled:opacity-55">
            Cari
          </button>
        </form>

        {rows.length === 0 ? (
          <Empty
            title="Tidak ada pelanggan yang cocok"
            hint={q || statusFilter ? "Coba kata kunci atau filter lain." : "Tambahkan pelanggan pertama lewat tombol di atas."}
          />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Nomor</Th>
                <Th>Nama</Th>
                <Th>Wilayah</Th>
                <Th>Kategori</Th>
                <Th>Meter</Th>
                <Th>Status</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id} className="hover:bg-ink-50/60">
                  <Td className="font-mono text-xs">{c.customerNo}</Td>
                  <Td>
                    <span className="block font-medium">{c.name}</span>
                    <span className="text-[11px] text-[var(--muted)]">{c.phone ?? "—"}</span>
                  </Td>
                  <Td className="text-sm">{c.area?.name ?? "—"}</Td>
                  <Td className="text-sm">{c.category?.name ?? "—"}</Td>
                  <Td className="text-sm">{c._count.meters}</Td>
                  <Td>
                    <Badge tone={STATUS_TONE[c.status]}>{STATUS_LABEL[c.status]}</Badge>
                  </Td>
                  <Td className="text-right">
                    <Link href={`/pelanggan/${c.id}`} className="text-xs font-medium text-aqua-600 underline-offset-2 transition-colors hover:text-aqua-700 hover:underline">
                      Detail
                    </Link>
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
                  href={{ pathname: "/pelanggan", query: { ...(q ? { q } : {}), ...(statusFilter ? { status: statusFilter } : {}), page: page - 1 } }}
                  className="inline-flex min-h-10 items-center rounded-lg border border-[var(--border-strong)] bg-white px-2.5 py-1.5 font-medium text-ink-700 transition hover:border-ink-300 hover:bg-ink-50"
                >
                  Sebelumnya
                </Link>
              )}
              {page < totalPages && (
                <Link
                  href={{ pathname: "/pelanggan", query: { ...(q ? { q } : {}), ...(statusFilter ? { status: statusFilter } : {}), page: page + 1 } }}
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
