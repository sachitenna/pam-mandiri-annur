import type { Metadata } from "next";
import Link from "next/link";
import {
  Users,
  Gauge,
  Receipt,
  Wallet,
  MessageSquareWarning,
  Wrench,
  ArrowUpRight,
  TrendingUp,
  AlertTriangle,
  CalendarCheck,
  CircleDollarSign,
} from "lucide-react";
import { requireUser } from "@/lib/auth";
import type { InvoiceStatus } from "@prisma/client";
import { hasPermission } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { formatRupiah, formatTanggal, NAMA_BULAN } from "@/lib/money";
import { grossReceivable, netReceivable } from "@/lib/receivable";
import { Badge, Card, Empty, Notice, PageHeader, Stat, Table, Td, Th } from "@/components/ui";
import { RevenueChart, ConsumptionChart, StatusDonut, GrowthChart, CHART_COLORS, type Point } from "@/components/charts";

export const metadata: Metadata = { title: "Dashboard" };

function greeting(d: Date) {
  const h = d.getHours();
  if (h < 11) return "Selamat pagi";
  if (h < 15) return "Selamat siang";
  if (h < 19) return "Selamat sore";
  return "Selamat malam";
}

function monthKey(d: Date) {
  return `${d.getFullYear()}-${d.getMonth()}`;
}

export default async function DashboardPage() {
  const user = await requireUser();

  const now = new Date();
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const sixMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 5, 1);

  const [
    customerActive,
    invoiceStatusGroups,
    paymentsToday,
    paymentsMonth,
    openComplaints,
    openWorkOrders,
    recentPayments,
    monthPayments,
    recentCustomers,
    recentComplaints,
    latestPeriod,
    customersEver,
    periodReadings,
  ] = await Promise.all([
    prisma.customer.count({ where: { status: "ACTIVE" } }),
    prisma.invoice.groupBy({ by: ["status"], _count: true, _sum: { total: true } }),
    prisma.payment.aggregate({
      where: { status: "POSTED", paidAt: { gte: startOfDay } },
      _sum: { amount: true },
      _count: true,
    }),
    prisma.payment.aggregate({
      where: { status: "POSTED", paidAt: { gte: startOfMonth } },
      _sum: { amount: true },
    }),
    prisma.complaint.count({ where: { status: { in: ["NEW", "VERIFIED", "IN_PROGRESS", "WAITING"] } } }),
    prisma.workOrder.count({ where: { status: { in: ["DRAFT", "ASSIGNED", "IN_PROGRESS"] } } }),
    prisma.payment.findMany({
      where: { status: "POSTED" },
      orderBy: { paidAt: "desc" },
      take: 6,
      select: {
        id: true,
        paymentNo: true,
        amount: true,
        paidAt: true,
        customer: { select: { customerNo: true, name: true } },
      },
    }),
    prisma.payment.findMany({
      where: { status: "POSTED", paidAt: { gte: sixMonthsAgo } },
      select: { amount: true, paidAt: true },
    }),
    prisma.customer.findMany({
      orderBy: { createdAt: "desc" },
      take: 5,
      select: { id: true, customerNo: true, name: true, createdAt: true },
    }),
    prisma.complaint.findMany({
      orderBy: { createdAt: "desc" },
      take: 5,
      select: { id: true, ticketNo: true, category: true, status: true, createdAt: true, customer: { select: { name: true } } },
    }),
    prisma.billingPeriod.findFirst({
      orderBy: [{ year: "desc" }, { month: "desc" }],
      select: { id: true, name: true, month: true, year: true, status: true },
    }),
    prisma.customer.findMany({ select: { createdAt: true } }),
    prisma.meterReading.groupBy({
      by: ["status"],
      where: { period: { year: now.getFullYear() } },
      _count: true,
      _sum: { usage: true },
    }),
  ]);

  /* ---- Deret 6 bulan: penerimaan, pemakaian air, pertumbuhan pelanggan ---- */
  const keys: string[] = [];
  const labels: string[] = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    keys.push(monthKey(d));
    labels.push(`${NAMA_BULAN[d.getMonth()].slice(0, 3)} ${String(d.getFullYear()).slice(2)}`);
  }

  const revenueBg = new Map(keys.map((k) => [k, 0]));
  for (const p of monthPayments) {
    const k = monthKey(p.paidAt);
    if (revenueBg.has(k)) revenueBg.set(k, (revenueBg.get(k) ?? 0) + p.amount);
  }
  const revenueData: Point[] = keys.map((k, i) => ({ label: labels[i], value: revenueBg.get(k) ?? 0 }));

  const monthStartKeys = keys.map((k) => {
    const [y, m] = k.split("-").map(Number);
    return new Date(y, m, 1);
  });

  const usageRows = await prisma.meterReading.groupBy({
    by: ["periodId"],
    where: { status: "APPROVED", period: { year: { gte: monthStartKeys[0].getFullYear() } } },
    _sum: { usage: true },
  });
  const periodsForUsage = await prisma.billingPeriod.findMany({
    where: { year: { gte: monthStartKeys[0].getFullYear() } },
    select: { id: true, year: true, month: true },
  });
  const periodKeyById = new Map(periodsForUsage.map((p) => [p.id, monthKey(new Date(p.year, p.month - 1, 1))]));
  const usageBg = new Map(keys.map((k) => [k, 0]));
  for (const row of usageRows) {
    const k = periodKeyById.get(row.periodId);
    if (k && usageBg.has(k)) usageBg.set(k, (usageBg.get(k) ?? 0) + (row._sum.usage ?? 0));
  }
  const usageData: Point[] = keys.map((k, i) => ({ label: labels[i], value: usageBg.get(k) ?? 0 }));

  const growthData: Point[] = monthStartKeys.map((start, i) => {
    const end = new Date(start.getFullYear(), start.getMonth() + 1, 1);
    return {
      label: labels[i],
      value: customersEver.filter((c) => c.createdAt < end).length,
    };
  });

  /* ---- Ringkasan tagihan ---- */
  const byStatus = new Map(invoiceStatusGroups.map((g) => [g.status, g]));
  const countOf = (s: InvoiceStatus) => byStatus.get(s)?._count ?? 0;
  const unpaid = countOf("UNPAID") + countOf("PARTIAL");
  const overdue = countOf("OVERDUE");
  const paid = countOf("PAID");
  const cancelled = countOf("CANCELLED");

  // Definisi piutang tunggal: lihat src/lib/receivable.ts (dipakai juga di
  // /tagihan, /laporan, dan ekspor CSV).
  const grossOutstanding = grossReceivable(
    invoiceStatusGroups.map((g) => ({ status: g.status, total: g._sum.total ?? 0 }))
  );
  const allocated = await prisma.paymentAllocation.aggregate({
    where: { invoice: { status: { in: ["UNPAID", "PARTIAL", "OVERDUE"] } }, payment: { status: "POSTED" } },
    _sum: { amount: true },
  });
  const netOutstanding = netReceivable(grossOutstanding, allocated._sum.amount ?? 0);

  const usageThisYear = periodReadings.reduce((s, r) => s + (r._sum.usage ?? 0), 0);
  const approvedReadings = periodReadings.find((r) => r.status === "APPROVED")?._count ?? 0;

  /* ---- Progres pencatatan meter periode terakhir ---- */
  const periodReadingsCount = latestPeriod
    ? await prisma.meterReading.count({ where: { periodId: latestPeriod.id } })
    : 0;
  const progress = customerActive > 0 ? Math.min(100, Math.round((periodReadingsCount / customerActive) * 100)) : 0;

  const showFinance = hasPermission(user.role, "payment.read");
  const showReading = hasPermission(user.role, "reading.read");

  const dateLabel = formatTanggal(now);

  return (
    <>
      <PageHeader
        eyebrow={dateLabel}
        title={`${greeting(now)}, ${user.name.split(" ")[0]}`}
        description="Berikut ringkasan operasional PAM Mandiri Annur berdasarkan data terbaru di sistem."
        action={
          <Link
            href="/laporan"
            className="inline-flex items-center gap-1.5 inline-flex min-h-11 items-center justify-center rounded-xl border border-[var(--border-strong)] bg-white px-3.5 py-2 text-sm font-medium text-ink-700 shadow-[0_1px_2px_rgba(18,59,80,0.05)] transition hover:border-ink-300 hover:bg-ink-50"
          >
            Lihat laporan <ArrowUpRight size={15} />
          </Link>
        }
      />

      {/* Kartu statistik */}
      <div className="grid gap-3 min-[420px]:grid-cols-2 sm:gap-4 xl:grid-cols-3 2xl:grid-cols-6">
        <Stat
          label="Pelanggan aktif"
          value={customerActive.toLocaleString("id-ID")}
          hint="Sambungan berstatus aktif"
          tone="info"
          icon={<Users size={17} />}
          href={hasPermission(user.role, "customer.read") ? "/pelanggan" : undefined}
        />
        {showReading && (
          <Stat
            label="Pemakaian tahun ini"
            value={`${usageThisYear.toLocaleString("id-ID")} m³`}
            hint={`${approvedReadings} pencatatan disetujui`}
            tone="ok"
            icon={<Gauge size={17} />}
            href="/pencatatan-meter"
          />
        )}
        <Stat
          label="Tagihan belum lunas"
          value={unpaid.toLocaleString("id-ID")}
          hint={`${overdue} lewat jatuh tempo`}
          tone={overdue > 0 ? "warn" : "neutral"}
          icon={<Receipt size={17} />}
          href={hasPermission(user.role, "invoice.read") ? "/tagihan" : undefined}
        />
        {showFinance ? (
          <Stat
            label="Penerimaan hari ini"
            value={formatRupiah(paymentsToday._sum.amount ?? 0)}
            hint={`${paymentsToday._count} transaksi tercatat`}
            tone="ok"
            icon={<Wallet size={17} />}
            href="/pembayaran"
          />
        ) : (
          <Stat
            label="Pekerjaan teknis terbuka"
            value={openWorkOrders}
            hint="Menunggu atau dikerjakan"
            tone="info"
            icon={<Wrench size={17} />}
            href={hasPermission(user.role, "workorder.read") ? "/pekerjaan-teknis" : undefined}
          />
        )}
        <Stat
          label="Pengaduan terbuka"
          value={openComplaints}
          hint="Belum selesai ditangani"
          tone={openComplaints > 0 ? "warn" : "neutral"}
          icon={<MessageSquareWarning size={17} />}
          href={hasPermission(user.role, "complaint.read") ? "/pengaduan" : undefined}
        />
        {showFinance && (
          <Stat
            label="Piutang tagihan"
            value={formatRupiah(netOutstanding)}
            hint="Sisa setelah pembayaran teralokasi"
            tone={netOutstanding > 0 ? "bad" : "neutral"}
            icon={<CircleDollarSign size={17} />}
            href="/tagihan"
          />
        )}
      </div>

      {/* Grafik utama */}
      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card
          className="xl:col-span-2"
          title="Pendapatan 6 bulan terakhir"
          description="Berdasarkan tanggal pembayaran yang sah (POSTED)."
          icon={<TrendingUp size={16} />}
          action={
            <span className="tabular rounded-lg bg-ink-50 px-2.5 py-1 text-[11px] font-medium text-ink-600">
              Bulan ini {formatRupiah(paymentsMonth._sum.amount ?? 0)}
            </span>
          }
        >
          {showFinance ? (
            <RevenueChart data={revenueData} />
          ) : (
            <Empty title="Data keuangan dibatasi" hint="Peran Anda tidak memiliki akses ke modul pembayaran." />
          )}
        </Card>

        <Card title="Status tagihan" description="Komposisi seluruh dokumen tagihan." icon={<Receipt size={16} />}>
          <StatusDonut
            data={[
              { label: "Lunas", value: paid, color: CHART_COLORS.green },
              { label: "Belum bayar", value: countOf("UNPAID"), color: CHART_COLORS.warn },
              { label: "Sebagian", value: countOf("PARTIAL"), color: CHART_COLORS.info },
              { label: "Terlambat", value: overdue, color: CHART_COLORS.danger },
              { label: "Dibatalkan", value: cancelled, color: CHART_COLORS.grid },
            ].filter((d) => d.value > 0)}
          />
        </Card>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card title="Konsumsi air bulanan" description="Total pemakaian dari pencatatan yang disetujui." icon={<Gauge size={16} />}>
          <ConsumptionChart data={usageData} />
        </Card>
        <Card title="Pertumbuhan pelanggan" description="Jumlah pelanggan kumulatif per akhir bulan." icon={<Users size={16} />}>
          <GrowthChart data={growthData} />
        </Card>

        <Card title="Progres pencatatan meter" description={latestPeriod ? `Periode ${latestPeriod.name}` : "Belum ada periode"} icon={<CalendarCheck size={16} />}>
          {latestPeriod ? (
            <div className="space-y-5">
              <div>
                <div className="mb-2 flex items-baseline justify-between">
                  <p className="text-sm font-medium text-ink-800">
                    {periodReadingsCount} <span className="text-ink-400">/ {customerActive}</span>
                  </p>
                  <span className="tabular text-xs font-semibold text-ink-600">{progress}%</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-ink-100">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-aqua-600 to-aqua-400 transition-[width] duration-500"
                    style={{ width: `${progress}%` }}
                  />
                </div>
                <p className="mt-2 text-[11px] text-[var(--muted)]">
                  Pencatatan terkumpul dibanding pelanggan aktif.
                </p>
              </div>

              <ul className="space-y-2.5 border-t border-[var(--border)] pt-4 text-sm">
                <li className="flex items-center justify-between gap-2">
                  <span className="text-ink-700">Tagihan lewat jatuh tempo</span>
                  <Badge tone={overdue > 0 ? "bad" : "ok"}>{overdue}</Badge>
                </li>
                <li className="flex items-center justify-between gap-2">
                  <span className="text-ink-700">Pengaduan belum selesai</span>
                  <Badge tone={openComplaints > 0 ? "warn" : "ok"}>{openComplaints}</Badge>
                </li>
                <li className="flex items-center justify-between gap-2">
                  <span className="text-ink-700">Pekerjaan teknis terbuka</span>
                  <Badge tone={openWorkOrders > 0 ? "info" : "ok"}>{openWorkOrders}</Badge>
                </li>
              </ul>

              {overdue > 0 || openComplaints > 0 || openWorkOrders > 0 ? (
                <Notice tone="warn" title="Perlu perhatian">
                  <span className="flex items-start gap-2">
                    <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                    Ada pekerjaan tertunda yang sebaiknya ditindaklanjuti hari ini.
                  </span>
                </Notice>
              ) : (
                <Notice tone="ok" title="Tidak ada hal mendesak">
                  Semua pekerjaan utama sudah tertangani.
                </Notice>
              )}
            </div>
          ) : (
            <Empty
              title="Belum ada periode tagihan"
              hint="Buat periode pencatatan terlebih dahulu di menu Pencatatan Meter."
            />
          )}
        </Card>
      </div>

      {/* Aktivitas */}
      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card
          className="xl:col-span-2"
          title="Pembayaran terakhir"
          description="Enam transaksi terakhir yang tercatat sah."
          action={
            showFinance ? (
              <Link href="/pembayaran" className="tap text-xs font-medium text-aqua-600 transition hover:text-aqua-700">
                Lihat semua
              </Link>
            ) : null
          }
          padded={false}
        >
          <div className="p-5">
            {!showFinance ? (
              <Empty title="Tidak tersedia" hint="Peran Anda tidak memiliki akses ke modul pembayaran." />
            ) : recentPayments.length === 0 ? (
              <Empty title="Belum ada pembayaran" hint="Pembayaran yang dicatat kasir akan tampil di sini." />
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>Nomor</Th>
                    <Th>Pelanggan</Th>
                    <Th className="text-right">Nominal</Th>
                    <Th>Tanggal</Th>
                  </tr>
                </thead>
                <tbody>
                  {recentPayments.map((p) => (
                    <tr key={p.id} className="hover:bg-ink-50/60">
                      <Td className="font-mono text-xs text-ink-500">{p.paymentNo}</Td>
                      <Td>
                        <span className="block text-sm font-medium text-ink-900">{p.customer.name}</span>
                        <span className="text-[11px] text-ink-400">{p.customer.customerNo}</span>
                      </Td>
                      <Td className="tabular text-right font-semibold">{formatRupiah(p.amount)}</Td>
                      <Td className="text-xs text-[var(--muted)]">{formatTanggal(p.paidAt)}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </div>
        </Card>

        <Card title="Aktivitas terbaru" description="Pelanggan dan pengaduan terakhir masuk.">
          <ol className="relative space-y-4 border-l border-[var(--border)] pl-4">
            {[...recentCustomers.map((c) => ({ kind: "customer" as const, at: c.createdAt, c })),
              ...recentComplaints.map((c) => ({ kind: "complaint" as const, at: c.createdAt, c }))]
              .sort((a, b) => b.at.getTime() - a.at.getTime())
              .slice(0, 6)
              .map((row) => (
                <li key={`${row.kind}-${row.c.id}`} className="relative">
                  <span
                    className={
                      row.kind === "customer"
                        ? "absolute top-1.5 -left-[21px] size-2.5 rounded-full bg-aqua-600 ring-3 ring-white"
                        : "absolute top-1.5 -left-[21px] size-2.5 rounded-full bg-warn-500 ring-3 ring-white"
                    }
                  />
                  {row.kind === "customer" ? (
                    <>
                      <p className="text-[13px] font-medium text-ink-900">Pelanggan baru: {row.c.name}</p>
                      <p className="text-[11px] text-[var(--muted)]">
                        {row.c.customerNo} · {formatTanggal(row.at)}
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="text-[13px] font-medium text-ink-900">
                        Pengaduan {row.c.category}
                      </p>
                      <p className="text-[11px] text-[var(--muted)]">
                        {row.c.customer.name} · {row.c.ticketNo} · {formatTanggal(row.at)}
                      </p>
                    </>
                  )}
                </li>
              ))}
            {recentCustomers.length === 0 && recentComplaints.length === 0 && (
              <li className="text-sm text-[var(--muted)]">Belum ada aktivitas tercatat.</li>
            )}
          </ol>
        </Card>
      </div>
    </>
  );
}
