import type { Metadata } from "next";
import Link from "next/link";
import { requirePagePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/rbac";
import { getSettings } from "@/lib/settings";
import { whatsappStats } from "@/lib/whatsapp/service";
import { getWhatsappProvider } from "@/lib/whatsapp/provider";
import { Notice, PageHeader, Stat } from "@/components/ui";
import { WhatsappConnector } from "./connector";

export const metadata: Metadata = { title: "Integrasi WhatsApp" };
export const dynamic = "force-dynamic";

export default async function WhatsappSettingsPage() {
  const user = await requirePagePermission("whatsapp.read");
  const canManage = hasPermission(user.role, "whatsapp.manage");
  const canSend = hasPermission(user.role, "whatsapp.send");

  const [settings, stats, snapshot] = await Promise.all([
    getSettings(),
    whatsappStats(),
    getWhatsappProvider().getStatus(),
  ]);
  // QR hanya untuk pemegang whatsapp.manage (kode pairing bisa ditautkan siapa pun).
  const safeSnapshot = canManage ? snapshot : { ...snapshot, qrDataUrl: null };

  return (
    <>
      <PageHeader
        title="Integrasi WhatsApp"
        description="Hubungkan nomor WhatsApp PAM untuk mengirim tagihan dan pengingat ke pelanggan."
        action={
          <div className="flex flex-wrap gap-3 text-sm font-medium">
            {canSend && (
              <Link href="/tagihan" className="tap text-aqua-600 underline-offset-2 hover:text-aqua-700 hover:underline">
                Tagih pelanggan →
              </Link>
            )}
            <Link href="/pengaturan/whatsapp/template" className="tap text-aqua-600 underline-offset-2 hover:text-aqua-700 hover:underline">
              Template pesan
            </Link>
            <Link href="/whatsapp/riwayat" className="tap text-aqua-600 underline-offset-2 hover:text-aqua-700 hover:underline">
              Riwayat
            </Link>
          </div>
        }
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Stat label="Pesan berhasil" value={String(stats.sent)} hint="Terkirim / sampai / dibaca" />
        <Stat label="Gagal / tidak pasti" value={String(stats.failed)} hint="Perlu ditinjau di riwayat" />
        <Stat label="Pelanggan opt-in" value={String(stats.consented)} hint="Menyetujui pengingat WhatsApp" />
      </div>

      <div className="mb-4">
        <Notice tone="info">
          Pengiriman bersifat satu per satu: satu klik hanya mengirim tagihan untuk satu pelanggan yang sudah
          memberi persetujuan. Aplikasi tidak mengirim pesan massal otomatis.
        </Notice>
      </div>

      <WhatsappConnector
        initial={safeSnapshot}
        canManage={canManage}
        settings={{
          paymentInfo: settings.whatsappPaymentInfo ?? settings.invoiceFooter ?? "",
          contact: settings.whatsappContact ?? "",
          rateLimitMinutes: settings.whatsappRateLimitMinutes,
          duplicateWindowMinutes: settings.whatsappDuplicateWindowMinutes,
          maxAttempts: settings.whatsappMaxAttempts,
        }}
      />
    </>
  );
}
