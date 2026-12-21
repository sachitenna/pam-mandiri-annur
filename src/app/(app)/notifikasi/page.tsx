import type { Metadata } from "next";
import Link from "next/link";
import { requirePagePermission } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { formatTanggalWaktu } from "@/lib/money";
import { Badge, Card, Empty, PageHeader } from "@/components/ui";
import { MarkAllReadButton, MarkReadButton } from "./forms";

export const metadata: Metadata = { title: "Notifikasi" };

const TYPE_LABEL: Record<string, string> = {
  INVOICE_ISSUED: "Tagihan terbit",
  INVOICE_DUE_SOON: "Jatuh tempo dekat",
  PAYMENT_RECEIVED: "Pembayaran",
  CUSTOMER_ARREAR: "Tunggakan",
  READING_REJECTED: "Pencatatan ditolak",
  COMPLAINT_NEW: "Pengaduan",
  WORKORDER_ASSIGNED: "Penugasan",
  LOW_STOCK: "Stok menipis",
  SYSTEM: "Sistem",
};

export default async function NotificationPage() {
  const user = await requirePagePermission("notification.read");

  const notifications = await prisma.notification.findMany({
    where: { OR: [{ userId: user.id }, { userId: null }] },
    orderBy: { createdAt: "desc" },
    take: 100,
    include: { customer: { select: { name: true } } },
  });

  const unread = notifications.filter((n) => !n.readAt).length;

  return (
    <>
      <PageHeader
        title="Notifikasi"
        description={unread > 0 ? `${unread} notifikasi belum dibaca.` : "Semua notifikasi sudah dibaca."}
        action={unread > 0 ? <MarkAllReadButton /> : null}
      />

      <Card>
        {notifications.length === 0 ? (
          <Empty title="Belum ada notifikasi" hint="Pemberitahuan tagihan, pembayaran, dan penugasan akan muncul di sini." />
        ) : (
          <ul className="divide-y">
            {notifications.map((n) => (
              <li key={n.id} className={n.readAt ? "py-3 opacity-70" : "py-3"}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {!n.readAt && <span className="h-1.5 w-1.5 rounded-full bg-aqua-500" />}
                      <Badge tone="neutral">{TYPE_LABEL[n.type] ?? n.type}</Badge>
                      <span className="text-[11px] text-[var(--muted)]">{formatTanggalWaktu(n.createdAt)}</span>
                    </div>
                    <p className="mt-1 text-sm font-medium">{n.title}</p>
                    {n.body && <p className="text-xs text-[var(--muted)]">{n.body}</p>}
                    {n.customer && <p className="text-[11px] text-[var(--muted)]">Pelanggan: {n.customer.name}</p>}
                  </div>
                  <div className="shrink-0 text-right">
                    {n.link && (
                      <Link href={n.link} className="block text-[11px] font-medium text-aqua-600 underline-offset-2 transition-colors hover:text-aqua-700 hover:underline">
                        Buka
                      </Link>
                    )}
                    {!n.readAt && <MarkReadButton id={n.id} />}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
