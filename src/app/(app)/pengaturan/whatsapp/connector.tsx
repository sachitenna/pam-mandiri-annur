"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Loader2, RefreshCw, Smartphone, Unplug, XCircle } from "lucide-react";
import {
  connectWhatsappAction,
  disconnectWhatsappAction,
  logoutWhatsappAction,
  reconnectWhatsappAction,
  resetWhatsappAction,
  saveWhatsappSettingsAction,
} from "@/app/actions/whatsapp";
import { emptyAction } from "@/lib/action-state";
import type { WaStatusSnapshot } from "@/lib/whatsapp/provider";
import { Field, FormMessage, SubmitButton, Textarea } from "@/components/form";
import { Badge, Card } from "@/components/ui";

const STATUS_META: Record<
  WaStatusSnapshot["status"],
  { label: string; tone: "ok" | "warn" | "bad" | "info" | "neutral"; hint: string }
> = {
  CONNECTED: { label: "Terhubung", tone: "ok", hint: "WhatsApp siap mengirim tagihan." },
  CONNECTING: { label: "Menghubungkan…", tone: "info", hint: "Sedang membuka koneksi ke WhatsApp." },
  QR_READY: { label: "Menunggu scan QR", tone: "warn", hint: "Scan QR di bawah dari aplikasi WhatsApp nomor pengirim." },
  DISCONNECTED: { label: "Terputus", tone: "neutral", hint: "Belum terhubung ke WhatsApp." },
  ERROR: { label: "Gagal", tone: "bad", hint: "Koneksi gagal. Periksa pesan kesalahan di bawah." },
  LOGGED_OUT: { label: "Keluar", tone: "bad", hint: "Sesi telah keluar dari perangkat. Perlu scan QR baru." },
};

function formatDateTime(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" });
}

export function WhatsappConnector({
  initial,
  canManage,
  settings,
}: {
  initial: WaStatusSnapshot;
  canManage: boolean;
  settings: {
    paymentInfo: string;
    contact: string;
    rateLimitMinutes: number;
    duplicateWindowMinutes: number;
    maxAttempts: number;
  };
}) {
  const [snapshot, setSnapshot] = useState<WaStatusSnapshot>(initial);
  const [pollFailed, setPollFailed] = useState(false);
  const [connectState, connectAction] = useActionState(connectWhatsappAction, emptyAction);
  const [reconnectState, reconnectAction] = useActionState(reconnectWhatsappAction, emptyAction);
  const [resetState, resetAction] = useActionState(resetWhatsappAction, emptyAction);
  const [disconnectState, disconnectAction] = useActionState(disconnectWhatsappAction, emptyAction);
  const [logoutState, logoutAction] = useActionState(logoutWhatsappAction, emptyAction);
  const [settingsState, settingsAction] = useActionState(saveWhatsappSettingsAction, emptyAction);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let cancelled = false;
    const poll = async () => {
      if (document.visibilityState === "visible") {
        try {
          const res = await fetch("/api/whatsapp/status", { cache: "no-store" });
          if (res.ok) {
            const data = (await res.json()) as WaStatusSnapshot;
            if (!cancelled) {
              setSnapshot(data);
              setPollFailed(false);
            }
          } else if (!cancelled) {
            setPollFailed(true);
          }
        } catch {
          if (!cancelled) setPollFailed(true);
        }
      }
      if (!cancelled) timer.current = setTimeout(poll, 2500);
    };
    timer.current = setTimeout(poll, 2500);
    return () => {
      cancelled = true;
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const meta = STATUS_META[snapshot.status] ?? STATUS_META.DISCONNECTED;
  const isConnected = snapshot.status === "CONNECTED";
  const isBusy = snapshot.status === "CONNECTING" || snapshot.status === "QR_READY";
  const actionMessage = connectState.error ?? reconnectState.error ?? resetState.error ?? disconnectState.error ?? logoutState.error;
  const actionSuccess = connectState.success ?? reconnectState.success ?? resetState.success ?? disconnectState.success ?? logoutState.success;

  return (
    <div className="space-y-4">
      <Card title="Status koneksi">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <Badge tone={meta.tone}>{meta.label}</Badge>
            {snapshot.senderNumber && (
              <span className="text-sm text-ink-700">
                Nomor pengirim: <span className="font-mono font-medium">{snapshot.senderNumber}</span>
              </span>
            )}
            {isBusy && <Loader2 size={15} className="animate-spin text-aqua-600" aria-hidden />}
          </div>
          <p className="text-sm text-[var(--muted)]">{meta.hint}</p>

          {pollFailed && (
            <p className="text-xs text-bad-600">Gagal membaca status terbaru. Mencoba lagi…</p>
          )}

          {snapshot.lastError && !isConnected && (
            <div className="flex items-start gap-2 rounded-xl border border-bad-500/25 bg-bad-100/60 px-3 py-2 text-xs text-bad-600">
              <XCircle size={14} className="mt-0.5 shrink-0" aria-hidden />
              <span className="break-words">{snapshot.lastError}</span>
            </div>
          )}

          {isConnected && (
            <div className="flex items-start gap-2 rounded-xl border border-ok-600/20 bg-ok-100/60 px-3 py-2 text-xs text-ok-600">
              <CheckCircle2 size={14} className="mt-0.5 shrink-0" aria-hidden />
              <span>WhatsApp terhubung sejak {formatDateTime(snapshot.lastConnectedAt)}. Pesan tagihan siap dikirim.</span>
            </div>
          )}

          {snapshot.status === "QR_READY" && (
            <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center">
              {snapshot.qrDataUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={snapshot.qrDataUrl}
                  alt="QR Code WhatsApp"
                  width={256}
                  height={256}
                  className="size-64 rounded-2xl border border-[var(--border)] bg-white p-2"
                />
              ) : (
                <div className="grid size-64 place-items-center rounded-2xl border border-dashed border-[var(--border-strong)] text-xs text-[var(--muted)]">
                  Menyiapkan QR…
                </div>
              )}
              <div className="max-w-sm space-y-1.5 text-sm text-ink-700">
                <p className="font-medium">Cara menghubungkan:</p>
                <ol className="list-decimal space-y-1 pl-4 text-xs text-[var(--muted)]">
                  <li>Buka WhatsApp di ponsel nomor pengirim PAM.</li>
                  <li>
                    Pilih <span className="font-medium text-ink-700">Perangkat tertaut</span> →{" "}
                    <span className="font-medium text-ink-700">Tautkan perangkat</span>.
                  </li>
                  <li>Scan QR di samping. QR berganti otomatis; jika kedaluwarsa, tunggu QR baru muncul.</li>
                </ol>
                <p className="text-[11px] text-[var(--muted)]">
                  Jangan bagikan QR ini. QR hanya bisa dipakai sekali dan tampil di halaman ini saja.
                </p>
              </div>
            </div>
          )}

          <div className="grid gap-2 text-xs text-[var(--muted)] sm:grid-cols-2">
            <div>
              Terakhir terputus: <span className="text-ink-700">{formatDateTime(snapshot.lastDisconnectedAt)}</span>
            </div>
            <div>
              Sesi tersimpan:{" "}
              <span className="text-ink-700">{snapshot.hasSession ? "ada (terenkripsi)" : "belum ada"}</span>
            </div>
          </div>

          {(actionMessage || actionSuccess) && (
            <FormMessage error={actionMessage} success={actionSuccess} />
          )}

          {canManage && (
            <div className="flex flex-wrap gap-2 border-t border-[var(--border)] pt-3">
              {!isConnected && !isBusy && (
                <form action={connectAction}>
                  <SubmitButton pendingText="Memulai…" variant="primary">
                    <Smartphone size={15} aria-hidden /> Hubungkan WhatsApp
                  </SubmitButton>
                </form>
              )}
              {(isConnected || snapshot.status === "ERROR") && (
                <form action={reconnectAction}>
                  <SubmitButton pendingText="Menghubungkan ulang…" variant="ghost">
                    <RefreshCw size={15} aria-hidden /> Hubungkan ulang
                  </SubmitButton>
                </form>
              )}
              {(snapshot.hasSession || snapshot.status === "ERROR" || snapshot.status === "LOGGED_OUT") && (
                <form action={resetAction}>
                  <SubmitButton
                    pendingText="Membuat sesi baru…"
                    variant="ghost"
                    confirm="Mulai sesi WhatsApp baru? Sesi lama dihapus dan Anda perlu scan QR ulang."
                  >
                    <RefreshCw size={15} aria-hidden /> Mulai sesi baru
                  </SubmitButton>
                </form>
              )}
              {isConnected && (
                <form action={disconnectAction}>
                  <SubmitButton
                    pendingText="Memutus…"
                    variant="ghost"
                    confirm="Putuskan koneksi WhatsApp? Sesi tetap tersimpan dan bisa disambungkan lagi tanpa scan QR."
                  >
                    <Unplug size={15} aria-hidden /> Putuskan
                  </SubmitButton>
                </form>
              )}
              {(isConnected || snapshot.status === "QR_READY" || snapshot.status === "CONNECTING" || snapshot.hasSession) && (
                <form action={logoutAction}>
                  <SubmitButton
                    pendingText="Memproses…"
                    variant="danger"
                    confirm="Logout WhatsApp? Sesi lama akan dihapus dan Anda perlu scan QR ulang untuk menghubungkan lagi."
                  >
                    Logout
                  </SubmitButton>
                </form>
              )}
            </div>
          )}
        </div>
      </Card>

      {canManage && (
        <Card
          title="Pengaturan pengiriman"
          description="Dipakai untuk seluruh pengiriman tagihan WhatsApp."
        >
          <form action={settingsAction} className="space-y-3">
            <FormMessage error={settingsState.error} success={settingsState.success} />
            <Textarea
              label="Informasi pembayaran"
              name="paymentInfo"
              rows={3}
              defaultValue={settings.paymentInfo}
              placeholder="mis. Transfer ke rekening BPD … a.n. PAM Mandiri Annur / bayar di kantor PAM."
              hint="Tampil di bagian informasi pembayaran pada pesan tagihan."
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field
                label="Nomor kontak PAM"
                name="contact"
                defaultValue={settings.contact}
                placeholder="mis. 0812-xxxx-xxxx"
                hint="Ditampilkan pada pesan sebagai kontak bantuan."
              />
              <Field
                label="Batas frekuensi (menit)"
                name="rateLimitMinutes"
                type="number"
                min={0}
                max={10080}
                defaultValue={settings.rateLimitMinutes}
                hint="Jeda minimal antar pengiriman ke pelanggan yang sama. 0 = tanpa batas."
              />
              <Field
                label="Jendela anti-duplikat (menit)"
                name="duplicateWindowMinutes"
                type="number"
                min={0}
                max={43200}
                defaultValue={settings.duplicateWindowMinutes}
                hint="Tagihan yang sama tidak dikirim ulang dalam jendela ini (kecuali via Kirim Ulang)."
              />
              <Field
                label="Maksimal percobaan ulang"
                name="maxAttempts"
                type="number"
                min={1}
                max={10}
                defaultValue={settings.maxAttempts}
                hint="Batas percobaan saat WhatsApp sedang tidak terhubung."
              />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <SubmitButton pendingText="Menyimpan…">Simpan pengaturan</SubmitButton>
              <Link
                href="/pengaturan/whatsapp/template"
                className="tap text-sm font-medium text-aqua-600 underline-offset-2 transition-colors hover:text-aqua-700 hover:underline"
              >
                Atur template pesan →
              </Link>
            </div>
          </form>
        </Card>
      )}
    </div>
  );
}
