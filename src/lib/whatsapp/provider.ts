import "server-only";

import type { WhatsappConnectionStatus } from "@prisma/client";

/** Kontrak provider pengiriman WhatsApp. Implementasi saat ini: Baileys. */
export type WaStatusSnapshot = {
  status: WhatsappConnectionStatus;
  senderNumber: string | null;
  qrDataUrl: string | null;
  lastConnectedAt: string | null;
  lastDisconnectedAt: string | null;
  lastError: string | null;
  updatedAt: string | null;
  /** true bila ada sesi tersimpan yang bisa dipulihkan tanpa scan QR. */
  hasSession: boolean;
};

export type SendOutcome =
  | { ok: true; providerMessageId: string }
  | { ok: false; code: "NOT_CONNECTED" | "UNKNOWN" | "FAILED"; error: string };

export type WhatsappProvider = {
  getStatus: () => Promise<WaStatusSnapshot>;
  connect: (options?: { fresh?: boolean }) => Promise<WaStatusSnapshot>;
  reconnect: () => Promise<WaStatusSnapshot>;
  disconnect: () => Promise<WaStatusSnapshot>;
  logout: () => Promise<WaStatusSnapshot>;
  sendText: (normalizedPhone: string, text: string) => Promise<SendOutcome>;
};

export function getWhatsappProvider(): WhatsappProvider {
  const g = globalThis as unknown as Record<string, WhatsappProvider | undefined>;
  // Test seam: pengujian otomatis dapat memasang provider palsu tanpa menyentuh Baileys.
  const override = g.__pamWhatsappProviderOverride;
  if (override) return override;
  // Import dinamis: halaman web tetap bisa dirender meski modul Baileys gagal dimuat.
  return {
    async getStatus() {
      const { getStatus } = await import("./manager");
      return getStatus();
    },
    async connect(options) {
      const { connect } = await import("./manager");
      return connect(options);
    },
    async reconnect() {
      const { reconnect } = await import("./manager");
      return reconnect();
    },
    async disconnect() {
      const { disconnect } = await import("./manager");
      return disconnect();
    },
    async logout() {
      const { logout } = await import("./manager");
      return logout();
    },
    async sendText(normalizedPhone, text) {
      const { sendText } = await import("./manager");
      return sendText(normalizedPhone, text);
    },
  };
}

/** Hanya untuk harness pengujian; jangan dipanggil dari kode aplikasi. */
export function setWhatsappProviderForTesting(provider: WhatsappProvider | null): void {
  const g = globalThis as unknown as Record<string, WhatsappProvider | undefined>;
  if (provider) g.__pamWhatsappProviderOverride = provider;
  else delete g.__pamWhatsappProviderOverride;
}
