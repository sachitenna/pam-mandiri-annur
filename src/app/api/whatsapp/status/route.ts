import "server-only";

import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { hasPermission } from "@/lib/rbac";
import { getWhatsappProvider, type WaStatusSnapshot } from "@/lib/whatsapp/provider";
import { bootstrapWhatsapp } from "@/lib/whatsapp/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const EMPTY: WaStatusSnapshot = {
  status: "DISCONNECTED",
  senderNumber: null,
  qrDataUrl: null,
  lastConnectedAt: null,
  lastDisconnectedAt: null,
  lastError: null,
  updatedAt: null,
  hasSession: false,
};

/**
 * Snapshot status koneksi WhatsApp untuk halaman admin.
 * Hanya status + QR (sekali pakai) yang dikirim; kredensial tidak pernah keluar.
 */
export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Sesi berakhir. Silakan masuk kembali." }, { status: 401 });
  }
  if (!hasPermission(user.role, "whatsapp.read")) {
    return NextResponse.json({ error: "Tidak memiliki akses." }, { status: 403 });
  }

  try {
    // Worker antrean + pemulihan sesi dijalankan sekali di proses ini.
    await bootstrapWhatsapp();
    const snapshot = await getWhatsappProvider().getStatus();
    // QR adalah kode pairing: siapa pun yang melihatnya bisa menautkan perangkat.
    // Hanya pemegang whatsapp.manage yang boleh menerimanya; pengguna read-only
    // tetap melihat status koneksi tanpa gambar QR.
    const canManage = hasPermission(user.role, "whatsapp.manage");
    const safe = canManage ? snapshot : { ...snapshot, qrDataUrl: null };
    return NextResponse.json(safe, {
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  } catch {
    // Jangan bocorkan detail internal; UI hanya perlu tahu status tidak tersedia.
    return NextResponse.json(
      { ...EMPTY, lastError: "Status WhatsApp tidak dapat dibaca saat ini." },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  }
}
