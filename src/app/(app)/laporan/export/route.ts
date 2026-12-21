import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { hasPermission } from "@/lib/rbac";
import { prisma } from "@/lib/db";

function csvCell(v: string | number | null | undefined): string {
  const s = v == null ? "" : String(v);
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function toCsv(rows: (string | number | null)[][]): string {
  return "\uFEFF" + rows.map((r) => r.map(csvCell).join(";")).join("\r\n");
}

/** Tanggal lokal YYYY-MM-DD; toISOString() bisa mundur sehari untuk tanggal tengah malam WIB. */
function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.redirect(new URL("/login", request.url));
  const url = new URL(request.url);
  const type = url.searchParams.get("type") ?? "pendapatan";
  const year = Number.parseInt(url.searchParams.get("year") ?? String(new Date().getFullYear()), 10);
  const start = new Date(year, 0, 1);
  const end = new Date(year + 1, 0, 1);

  let rows: (string | number | null)[][] = [];
  let filename = `laporan-${type}-${year}.csv`;

  if (type === "pendapatan") {
    const payments = await prisma.payment.findMany({
      where: { status: "POSTED", paidAt: { gte: start, lt: end } },
      orderBy: { paidAt: "asc" },
      include: { customer: { select: { customerNo: true, name: true } }, method: { select: { name: true } } },
    });
    rows = [["Tanggal", "Nomor", "Pelanggan", "No Pelanggan", "Metode", "Nominal"]];
    for (const p of payments) {
      rows.push([
        ymd(p.paidAt),
        p.paymentNo,
        p.customer.name,
        p.customer.customerNo,
        p.method.name,
        p.amount,
      ]);
    }
  } else if (type === "tunggakan") {
    const invoices = await prisma.invoice.findMany({
      where: { status: { in: ["UNPAID", "PARTIAL", "OVERDUE"] } },
      orderBy: [{ dueDate: "asc" }],
      include: {
        customer: { select: { customerNo: true, name: true, phone: true } },
        period: { select: { name: true } },
        allocations: { select: { amount: true } },
      },
    });
    rows = [["Nomor tagihan", "Pelanggan", "No Pelanggan", "Telepon", "Periode", "Jatuh tempo", "Total", "Dibayar", "Sisa"]];
    for (const inv of invoices) {
      const paid = inv.allocations.reduce((s, a) => s + a.amount, 0);
      rows.push([
        inv.invoiceNo,
        inv.customer.name,
        inv.customer.customerNo,
        inv.customer.phone ?? "",
        inv.period.name,
        ymd(inv.dueDate),
        inv.total,
        paid,
        Math.max(0, inv.total - paid),
      ]);
    }
  } else if (type === "pemakaian") {
    const readings = await prisma.meterReading.findMany({
      where: { status: "APPROVED", createdAt: { gte: start, lt: end } },
      orderBy: { createdAt: "asc" },
      include: {
        customer: { select: { customerNo: true, name: true, area: { select: { name: true } } } },
        period: { select: { name: true } },
      },
    });
    rows = [["Periode", "Pelanggan", "No Pelanggan", "Wilayah", "Meter awal", "Meter akhir", "Pemakaian (m3)"]];
    for (const r of readings) {
      rows.push([
        r.period.name,
        r.customer.name,
        r.customer.customerNo,
        r.customer.area?.name ?? "",
        r.prevReading,
        r.reading,
        r.usage,
      ]);
    }
  } else if (type === "kas") {
    const [payments, expenses] = await Promise.all([
      prisma.payment.findMany({
        where: { status: "POSTED", paidAt: { gte: start, lt: end } },
        include: { method: { select: { name: true } } },
      }),
      prisma.expense.findMany({
        where: { date: { gte: start, lt: end } },
        include: { category: { select: { name: true } } },
      }),
    ]);
    const months = Array.from({ length: 12 }, (_, m) => {
      const inMonth = payments.filter((p) => p.paidAt.getMonth() === m).reduce((s, p) => s + p.amount, 0);
      const outMonth = expenses.filter((e) => e.date.getMonth() === m).reduce((s, e) => s + e.amount, 0);
      return [new Date(year, m, 1).toLocaleDateString("id-ID", { month: "long" }), inMonth, outMonth, inMonth - outMonth];
    });
    rows = [["Bulan", "Penerimaan", "Pengeluaran", "Arus kas bersih"], ...months];
  } else {
    return NextResponse.json({ error: "Jenis laporan tidak dikenal." }, { status: 400 });
  }

  if (rows.length <= 1) filename = `laporan-${type}-${year}-kosong.csv`;

  if (!hasPermission(user.role, "report.read")) {
    return NextResponse.json({ error: "Tidak berhak." }, { status: 403 });
  }

  return new NextResponse(toCsv(rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
