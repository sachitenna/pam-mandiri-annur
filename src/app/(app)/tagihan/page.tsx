import type { Metadata } from "next";
import Link from "next/link";
import { requirePagePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { formatRupiah, formatTanggal } from "@/lib/money";
import { ACTIVE_RECEIVABLE_STATUSES, netReceivable } from "@/lib/receivable";
import { getSettings, checkBillingReady } from "@/lib/settings";
import { Badge, Card, Empty, Notice, PageHeader, Table, Td, Th, inputClass } from "@/components/ui";
import { CancelInvoiceForm, GenerateInvoicesForm, MarkOverdueButton } from "./forms";
import { WhatsappBillingList, type BillingTarget } from "./whatsapp-billing";
import { listBillingCustomers } from "@/lib/whatsapp/service";

export const metadata: Metadata = { title: "Tagihan" };

const STATUS_LABEL = {
  DRAFT: "Draf", PENDING_APPROVAL: "Menunggu persetujuan", UNPAID: "Belum bayar",
  PARTIAL: "Sebagian", PAID: "Lunas", OVERDUE: "Lewat jatuh tempo", CANCELLED: "Dibatalkan",
} as const;
const STATUS_TONE = {
  DRAFT: "neutral", PENDING_APPROVAL: "warn", UNPAID: "warn",
  PARTIAL: "info", PAID: "ok", OVERDUE: "bad", CANCELLED: "neutral",
} as const;

function remaining(total: number, allocated: number): number {
  return Math.max(0, total - allocated);
}

export default async function InvoicePage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; q?: string; page?: string }>;
}) {
  const user = await requirePagePermission("invoice.read");
  const sp = await searchParams;
  const q = (sp.q ?? "").trim();
  const statusFilter = sp.status && sp.status in STATUS_LABEL ? (sp.status as keyof typeof STATUS_LABEL) : undefined;
  const page = Math.max(1, Number.parseInt(sp.page ?? "1", 10) || 1);
  const pageSize = 25;

  const where = {
    ...(statusFilter ? { status: statusFilter } : {}),
    ...(q
      ? {
          OR: [
            { invoiceNo: { contains: q, mode: "insensitive" as const } },
            { customer: { name: { contains: q, mode: "insensitive" as const } } },
            { customer: { customerNo: { contains: q, mode: "insensitive" as const } } },
          ],
        }
      : {}),
  };

  const [rows, total, periods, settings, tariffCount, customerCount, sums, allocatedActive] = await Promise.all([
    prisma.invoice.findMany({
      where,
      orderBy: [{ issuedAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        customer: { select: { customerNo: true, name: true } },
        period: { select: { name: true } },
        allocations: { select: { amount: true } },
      },
    }),
    prisma.invoice.count({ where }),
    prisma.billingPeriod.findMany({ where: { status: "OPEN" }, orderBy: [{ year: "desc" }, { month: "desc" }] }),
    getSettings(),
    prisma.tariffPlan.count({ where: { active: true } }),
    prisma.customer.count({ where: { status: "ACTIVE" } }),
    prisma.invoice.groupBy({ by: ["status"], _sum: { total: true }, _count: true }),
    // Alokasi pembayaran sah hanya untuk tagihan aktif; dipakai agar kartu
    // "Piutang tagihan" memakai definisi yang sama dengan dashboard/laporan.
    prisma.paymentAllocation.aggregate({
      where: {
        invoice: { status: { in: [...ACTIVE_RECEIVABLE_STATUSES] } },
        payment: { status: "POSTED" },
      },
      _sum: { amount: true },
    }),
  ]);

  const canSendWhatsapp = hasPermission(user.role, "whatsapp.send");
  const billingTargets: BillingTarget[] = canSendWhatsapp
    ? (await listBillingCustomers({ q, take: 50 })).map((c) => ({
        ...c,
        lastSentAt: c.lastSentAt ? c.lastSentAt.toISOString() : null,
      }))
    : [];

  const readiness = checkBillingReady(settings, { tariffs: tariffCount, customers: customerCount });
  const canGenerate = hasPermission(user.role, "invoice.generate");
  const canCancel = hasPermission(user.role, "invoice.cancel");
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const sumFor = (statuses: string[]) => {
    const picked = sums.filter((s) => statuses.includes(s.status));
    return {
      amount: picked.reduce((acc, s) => acc + (s._sum.total ?? 0), 0),
      count: picked.reduce((acc, s) => acc + s._count, 0),
    };
  };
  const unpaid = sumFor(["UNPAID", "PARTIAL", "OVERDUE"]);
  const paid = sumFor(["PAID"]);
  const receivable = netReceivable(unpaid.amount, allocatedActive._sum.amount ?? 0);

  return (
    <>
      <PageHeader
        title="Tagihan"
        description="Tagihan diterbitkan dari pencatatan meter yang sudah disetujui."
        action={
          canGenerate ? (
            <GenerateInvoicesForm periods={periods.map((p) => ({ value: p.id, label: p.name }))} />
          ) : null
        }
      />

      {!readiness.ready && canGenerate && (
        <div className="mb-4">
          <Notice tone="warn">
            <p className="font-medium">Tagihan belum bisa diterbitkan sampai konfigurasi lengkap:</p>
            <ul className="mt-1 list-disc pl-5 text-xs">
              {readiness.problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
            <Link href="/pengaturan" className="mt-2 inline-block text-xs font-medium text-aqua-600 underline-offset-2 transition-colors hover:text-aqua-700 hover:underline">
              Buka pengaturan
            </Link>
          </Notice>
        </div>
      )}

      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-soft)]">
          <p className="text-xs text-[var(--muted)]">Piutang tagihan</p>
          <p className="mt-1 text-lg font-semibold">{formatRupiah(receivable)}</p>
          <p className="text-[11px] text-[var(--muted)]">{unpaid.count} tagihan</p>
        </div>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-soft)]">
          <p className="text-xs text-[var(--muted)]">Sudah lunas</p>
          <p className="mt-1 text-lg font-semibold">{formatRupiah(paid.amount)}</p>
          <p className="text-[11px] text-[var(--muted)]">{paid.count} tagihan</p>
        </div>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-soft)]">
          <p className="text-xs text-[var(--muted)]">Status jatuh tempo</p>
          <div className="mt-1.5">
            <MarkOverdueButton />
          </div>
          <p className="mt-1 text-[11px] text-[var(--muted)]">Menandai tagihan yang melewati tanggal jatuh tempo.</p>
        </div>
      </div>

      <Card>
        <form className="mb-3 flex flex-wrap gap-2">
          <input
            name="q"
            defaultValue={q}
            placeholder="Cari nomor tagihan atau pelanggan…"
            className={`${inputClass} max-w-sm flex-1`}
          />
          <select name="status" defaultValue={statusFilter ?? ""} className={`${inputClass} w-48`}>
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
            title="Belum ada tagihan"
            hint="Pastikan pencatatan meter sudah disetujui, lalu gunakan tombol 'Terbitkan tagihan'."
          />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Nomor</Th>
                <Th>Pelanggan</Th>
                <Th>Periode</Th>
                <Th className="text-right">Total</Th>
                <Th className="text-right">Sisa</Th>
                <Th>Jatuh tempo</Th>
                <Th>Status</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {rows.map((inv) => {
                const alloc = inv.allocations.reduce((s, a) => s + a.amount, 0);
                return (
                  <tr key={inv.id} className="hover:bg-ink-50/60">
                    <Td className="font-mono text-xs">{inv.invoiceNo}</Td>
                    <Td>
                      <span className="block text-sm font-medium">{inv.customer.name}</span>
                      <span className="text-[11px] text-[var(--muted)]">{inv.customer.customerNo}</span>
                    </Td>
                    <Td className="text-sm">{inv.period.name}</Td>
                    <Td className="text-right text-sm font-medium">{formatRupiah(inv.total)}</Td>
                    <Td className="text-right text-sm">{formatRupiah(remaining(inv.total, alloc))}</Td>
                    <Td className="text-xs">{formatTanggal(inv.dueDate)}</Td>
                    <Td>
                      <Badge tone={STATUS_TONE[inv.status]}>{STATUS_LABEL[inv.status]}</Badge>
                    </Td>
                    <Td className="space-x-3 text-right whitespace-nowrap">
                      <Link href={`/tagihan/${inv.id}`} className="tap text-xs font-medium text-aqua-600 underline-offset-2 transition-colors hover:text-aqua-700 hover:underline">
                        Detail
                      </Link>
                      {canCancel && inv.status !== "CANCELLED" && alloc === 0 && (
                        <CancelInvoiceForm id={inv.id} />
                      )}
                    </Td>
                  </tr>
                );
              })}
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
                  href={{ pathname: "/tagihan", query: { ...(q ? { q } : {}), ...(statusFilter ? { status: statusFilter } : {}), page: page - 1 } }}
                  className="inline-flex min-h-10 items-center rounded-lg border border-[var(--border-strong)] bg-white px-2.5 py-1.5 font-medium text-ink-700 transition hover:border-ink-300 hover:bg-ink-50"
                >
                  Sebelumnya
                </Link>
              )}
              {page < totalPages && (
                <Link
                  href={{ pathname: "/tagihan", query: { ...(q ? { q } : {}), ...(statusFilter ? { status: statusFilter } : {}), page: page + 1 } }}
                  className="inline-flex min-h-10 items-center rounded-lg border border-[var(--border-strong)] bg-white px-2.5 py-1.5 font-medium text-ink-700 transition hover:border-ink-300 hover:bg-ink-50"
                >
                  Berikutnya
                </Link>
              )}
            </div>
          </nav>
        )}
      </Card>

      {canSendWhatsapp && (
        <div className="mt-4">
          <Card
            title="Tagih via WhatsApp"
            description="Satu klik mengirim tagihan untuk satu pelanggan. Hanya pelanggan yang sudah memberi persetujuan."
            action={
              <Link
                href="/pengaturan/whatsapp"
                className="tap text-xs font-medium text-aqua-600 underline-offset-2 transition-colors hover:text-aqua-700 hover:underline"
              >
                Status WhatsApp →
              </Link>
            }
          >
            <WhatsappBillingList targets={billingTargets} />
          </Card>
        </div>
      )}
    </>
  );
}
