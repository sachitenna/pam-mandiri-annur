import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePagePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { formatRupiah, formatTanggal } from "@/lib/money";
import { Badge, Card, Empty, PageHeader, Table, Td, Th } from "@/components/ui";
import { EditCustomerForm } from "../forms";
import { ArchiveCustomerForm } from "./archive-form";
import { WhatsappConsentForm } from "./whatsapp-consent";

export const metadata: Metadata = { title: "Detail Pelanggan" };

const STATUS_LABEL = { ACTIVE: "Aktif", INACTIVE: "Nonaktif", SUSPENDED: "Diputus", ARCHIVED: "Diarsipkan" } as const;
const STATUS_TONE = { ACTIVE: "ok", INACTIVE: "neutral", SUSPENDED: "warn", ARCHIVED: "bad" } as const;
const INVOICE_LABEL = {
  DRAFT: "Draf", PENDING_APPROVAL: "Menunggu persetujuan", UNPAID: "Belum bayar",
  PARTIAL: "Sebagian", PAID: "Lunas", OVERDUE: "Lewat jatuh tempo", CANCELLED: "Dibatalkan",
} as const;
const INVOICE_TONE = {
  DRAFT: "neutral", PENDING_APPROVAL: "warn", UNPAID: "warn",
  PARTIAL: "info", PAID: "ok", OVERDUE: "bad", CANCELLED: "neutral",
} as const;

export default async function CustomerDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePagePermission("customer.read");
  const { id } = await params;

  const [customer, areas, categories, tariffs] = await Promise.all([
    prisma.customer.findUnique({
      where: { id },
      include: {
        area: true,
        category: true,
        tariffPlan: true,
        meters: { orderBy: { installedAt: "desc" } },
        invoices: {
          orderBy: { issuedAt: "desc" },
          take: 12,
          select: { id: true, invoiceNo: true, periodId: true, total: true, status: true, dueDate: true, issuedAt: true, period: { select: { name: true } } },
        },
        readings: {
          orderBy: { recordedAt: "desc" },
          take: 12,
          select: { id: true, reading: true, usage: true, status: true, recordedAt: true, period: { select: { name: true } } },
        },
      },
    }),
    prisma.serviceArea.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    prisma.customerCategory.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    prisma.tariffPlan.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
  ]);

  if (!customer) notFound();

  const consent = await prisma.whatsappConsent.findUnique({ where: { customerId: customer.id } });

  const canWrite = hasPermission(user.role, "customer.write");
  const canArchive = hasPermission(user.role, "customer.delete") && customer.status !== "ARCHIVED";

  return (
    <>
      <PageHeader
        title={customer.name}
        description={`${customer.customerNo} · terdaftar ${formatTanggal(customer.joinedAt)}`}
        action={
          <Link href="/pelanggan" className="tap text-sm font-medium text-aqua-600 underline-offset-2 transition-colors hover:text-aqua-700 hover:underline">
            ← Kembali ke daftar
          </Link>
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="min-w-0 space-y-4 lg:col-span-2">
          {canWrite ? (
            <Card title="Data pelanggan">
              <EditCustomerForm
                id={customer.id}
                defaults={{
                  name: customer.name,
                  phone: customer.phone ?? "",
                  address: customer.address,
                  areaId: customer.areaId ?? "",
                  categoryId: customer.categoryId ?? "",
                  tariffPlanId: customer.tariffPlanId ?? "",
                  status: customer.status,
                  notes: customer.notes ?? "",
                }}
                areas={areas.map((a) => ({ value: a.id, label: a.name }))}
                categories={categories.map((c) => ({ value: c.id, label: c.name }))}
                tariffs={tariffs.map((t) => ({ value: t.id, label: t.name }))}
              />
            </Card>
          ) : (
            <Card title="Data pelanggan">
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                <div><dt className="text-[var(--muted)]">Alamat</dt><dd>{customer.address}</dd></div>
                <div><dt className="text-[var(--muted)]">Telepon</dt><dd>{customer.phone ?? "—"}</dd></div>
                <div><dt className="text-[var(--muted)]">Wilayah</dt><dd>{customer.area?.name ?? "—"}</dd></div>
                <div><dt className="text-[var(--muted)]">Kategori</dt><dd>{customer.category?.name ?? "—"}</dd></div>
                <div><dt className="text-[var(--muted)]">Paket tarif</dt><dd>{customer.tariffPlan?.name ?? "—"}</dd></div>
                <div><dt className="text-[var(--muted)]">Status</dt><dd>{STATUS_LABEL[customer.status]}</dd></div>
              </dl>
            </Card>
          )}

          <Card title="Tagihan terakhir">
            {customer.invoices.length === 0 ? (
              <Empty title="Belum ada tagihan" hint="Tagihan muncul setelah pencatatan meter disetujui dan diterbitkan." />
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>Nomor</Th>
                    <Th>Periode</Th>
                    <Th className="text-right">Total</Th>
                    <Th>Jatuh tempo</Th>
                    <Th>Status</Th>
                  </tr>
                </thead>
                <tbody>
                  {customer.invoices.map((inv) => (
                    <tr key={inv.id}>
                      <Td className="font-mono text-xs">{inv.invoiceNo}</Td>
                      <Td className="text-sm">{inv.period.name}</Td>
                      <Td className="text-right font-medium">{formatRupiah(inv.total)}</Td>
                      <Td className="text-xs">{formatTanggal(inv.dueDate)}</Td>
                      <Td><Badge tone={INVOICE_TONE[inv.status]}>{INVOICE_LABEL[inv.status]}</Badge></Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>

          <Card title="Riwayat pencatatan meter">
            {customer.readings.length === 0 ? (
              <Empty title="Belum ada pencatatan" />
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>Periode</Th>
                    <Th className="text-right">Meter</Th>
                    <Th className="text-right">Pemakaian</Th>
                    <Th>Tanggal</Th>
                    <Th>Status</Th>
                  </tr>
                </thead>
                <tbody>
                  {customer.readings.map((r) => (
                    <tr key={r.id}>
                      <Td className="text-sm">{r.period.name}</Td>
                      <Td className="text-right font-mono text-xs">{r.reading}</Td>
                      <Td className="text-right text-sm">{r.usage} m3</Td>
                      <Td className="text-xs">{formatTanggal(r.recordedAt)}</Td>
                      <Td className="text-xs">{r.status}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
        </div>

        <div className="min-w-0 space-y-4">
          <Card title="Status & meter">
            <div className="space-y-3 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-[var(--muted)]">Status pelanggan</span>
                <Badge tone={STATUS_TONE[customer.status]}>{STATUS_LABEL[customer.status]}</Badge>
              </div>
              {customer.meters.length === 0 ? (
                <p className="text-xs text-[var(--muted)]">Belum ada meter terpasang.</p>
              ) : (
                <ul className="space-y-2">
                  {customer.meters.map((m) => (
                    <li key={m.id} className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-white px-2.5 py-2 text-sm font-medium text-ink-700 transition hover:border-ink-300 hover:bg-ink-50">
                      <p className="font-mono text-xs">{m.serialNumber}</p>
                      <p className="text-[11px] text-[var(--muted)]">
                        {m.size ?? "ukuran —"} · awal {m.initialReading} · {m.status}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Card>

          <Card title="Persetujuan WhatsApp">
            <WhatsappConsentForm
              customerId={customer.id}
              optIn={consent?.optIn ?? false}
              canWrite={hasPermission(user.role, "customer.write")}
            />
          </Card>

          {customer.notes && (
            <Card title="Catatan">
              <p className="text-sm whitespace-pre-line text-ink-800">{customer.notes}</p>
            </Card>
          )}

          {canArchive && (
            <Card title="Zona berbahaya">
              <ArchiveCustomerForm id={customer.id} />
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
