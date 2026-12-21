import type { Metadata } from "next";
import { requirePagePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { formatTanggal } from "@/lib/money";
import { Badge, Card, Empty, PageHeader, Table, Td, Th } from "@/components/ui";
import { CreatePeriodForm, PeriodStatusForm, RecordReadingForm, ReviewForm } from "./forms";

export const metadata: Metadata = { title: "Pencatatan Meter" };

const STATUS_LABEL = {
  PENDING: "Belum dicatat",
  RECORDED: "Tercatat",
  NEEDS_REVIEW: "Perlu tinjauan",
  APPROVED: "Disetujui",
  REJECTED: "Ditolak",
} as const;

const STATUS_TONE = {
  PENDING: "neutral",
  RECORDED: "info",
  NEEDS_REVIEW: "warn",
  APPROVED: "ok",
  REJECTED: "bad",
} as const;

const ANOMALY_LABEL: Record<string, string> = {
  HIGH_USAGE: "Pemakaian tinggi",
  LOW_USAGE: "Pemakaian rendah",
  ZERO_USAGE: "Pemakaian nol",
  METER_BROKEN: "Meter rusak",
  NO_ACCESS: "Tidak bisa diakses",
};

export default async function ReadingPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string }>;
}) {
  const user = await requirePagePermission("reading.read");
  const sp = await searchParams;

  const periods = await prisma.billingPeriod.findMany({
    orderBy: [{ year: "desc" }, { month: "desc" }],
    take: 24,
  });

  const selected =
    periods.find((p) => p.id === sp.period) ??
    periods.find((p) => p.status === "OPEN") ??
    periods[0] ??
    null;

  const [readings, meters, activeCustomers] = await Promise.all([
    selected
      ? prisma.meterReading.findMany({
          where: { periodId: selected.id },
          orderBy: [{ status: "asc" }, { recordedAt: "desc" }],
          include: {
            customer: { select: { customerNo: true, name: true } },
            meter: { select: { serialNumber: true } },
            recordedBy: { select: { name: true } },
          },
        })
      : Promise.resolve([]),
    prisma.meter.findMany({
      where: { status: "ACTIVE", customer: { status: "ACTIVE" } },
      orderBy: { customer: { name: "asc" } },
      take: 500,
      select: { id: true, serialNumber: true, customerId: true, customer: { select: { name: true, customerNo: true } } },
    }),
    prisma.customer.count({ where: { status: "ACTIVE" } }),
  ]);

  const canWrite = hasPermission(user.role, "reading.write");
  const canVerify = hasPermission(user.role, "reading.verify");

  const counted = readings.length;
  const approved = readings.filter((r) => r.status === "APPROVED").length;
  const review = readings.filter((r) => r.status === "NEEDS_REVIEW").length;

  return (
    <>
      <PageHeader
        title="Pencatatan Meter"
        description="Catat angka meter per periode, lalu setujui sebelum tagihan diterbitkan."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <CreatePeriodForm />
            {canWrite && selected?.status === "OPEN" && (
              <RecordReadingForm
                periods={periods.filter((p) => p.status === "OPEN").map((p) => ({ value: p.id, label: p.name }))}
                meters={meters.map((m) => ({
                  id: m.id,
                  customerId: m.customerId,
                  label: `${m.customer.name} · ${m.customer.customerNo} · ${m.serialNumber}`,
                }))}
              />
            )}
          </div>
        }
      />

      {periods.length === 0 ? (
        <Card>
          <Empty
            title="Belum ada periode tagihan"
            hint="Buka periode terlebih dahulu. Pencatatan meter selalu terikat pada satu periode."
          />
        </Card>
      ) : (
        <>
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <form className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                <select
                  name="period"
                  defaultValue={selected?.id ?? ""}
                  className="inline-flex w-full min-w-0 items-center justify-center gap-2 min-h-11 rounded-xl border border-[var(--border-strong)] bg-white px-3.5 py-2 text-sm font-medium text-ink-800 shadow-[0_1px_2px_rgba(18,59,80,0.05)] transition hover:border-ink-300 hover:bg-ink-50 disabled:opacity-55 sm:w-auto sm:whitespace-nowrap"
                >
                  {periods.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} {p.status === "CLOSED" ? "(ditutup)" : ""}
                    </option>
                  ))}
                </select>
                <button type="submit" className="inline-flex w-full shrink-0 items-center justify-center gap-2 min-h-11 rounded-xl border border-[var(--border-strong)] bg-white px-3.5 py-2 text-sm font-medium text-ink-800 shadow-[0_1px_2px_rgba(18,59,80,0.05)] transition hover:border-ink-300 hover:bg-ink-50 disabled:opacity-55 sm:w-auto sm:whitespace-nowrap">
                  Tampilkan
                </button>
              </form>
              {selected && (
                <div className="flex items-center gap-3 text-xs">
                  <Badge tone={selected.status === "OPEN" ? "ok" : "neutral"}>
                    {selected.status === "OPEN" ? "Periode terbuka" : "Periode ditutup"}
                  </Badge>
                  {canVerify && <PeriodStatusForm id={selected.id} status={selected.status} />}
                </div>
              )}
            </div>

            {selected && (
              <div className="mt-3 grid gap-2 text-xs text-[var(--muted)] sm:grid-cols-4">
                <span>Pelanggan aktif: <strong className="text-ink-900">{activeCustomers}</strong></span>
                <span>Tercatat: <strong className="text-ink-900">{counted}</strong></span>
                <span>Disetujui: <strong className="text-ink-900">{approved}</strong></span>
                <span>Perlu tinjauan: <strong className="text-ink-900">{review}</strong></span>
              </div>
            )}
          </Card>

          <Card className="mt-4" title={selected ? `Pencatatan ${selected.name}` : "Pencatatan"}>
            {readings.length === 0 ? (
              <Empty
                title="Belum ada pencatatan pada periode ini"
                hint={canWrite ? "Gunakan tombol 'Catat meter' untuk menambah pencatatan." : "Belum ada data yang bisa ditampilkan."}
              />
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>Pelanggan</Th>
                    <Th>Meter</Th>
                    <Th className="text-right">Awal</Th>
                    <Th className="text-right">Akhir</Th>
                    <Th className="text-right">Pakai</Th>
                    <Th>Status</Th>
                    <Th>Petugas</Th>
                    <Th />
                  </tr>
                </thead>
                <tbody>
                  {readings.map((r) => (
                    <tr key={r.id} className="hover:bg-ink-50/60">
                      <Td>
                        <span className="block text-sm font-medium">{r.customer.name}</span>
                        <span className="text-[11px] text-[var(--muted)]">{r.customer.customerNo}</span>
                      </Td>
                      <Td className="font-mono text-xs">{r.meter.serialNumber}</Td>
                      <Td className="text-right font-mono text-xs">{r.prevReading}</Td>
                      <Td className="text-right font-mono text-xs">{r.reading}</Td>
                      <Td className="text-right text-sm font-medium">{r.usage} m3</Td>
                      <Td>
                        <Badge tone={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Badge>
                        {r.anomalyFlag && (
                          <span className="mt-1 block text-[11px] text-warn-600">{ANOMALY_LABEL[r.anomalyFlag] ?? r.anomalyFlag}</span>
                        )}
                        {r.reviewNote && <span className="mt-1 block text-[11px] text-[var(--muted)]">{r.reviewNote}</span>}
                      </Td>
                      <Td className="text-xs">
                        <span className="block">{r.recordedBy.name}</span>
                        <span className="text-[var(--muted)]">{formatTanggal(r.recordedAt)}</span>
                      </Td>
                      <Td className="w-40">
                        {canVerify && r.status !== "APPROVED" && selected?.status === "OPEN" && <ReviewForm id={r.id} />}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
        </>
      )}
    </>
  );
}
