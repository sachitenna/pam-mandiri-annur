import "server-only";

import type { AuthenticationCreds, AuthenticationState, WASocket } from "@whiskeysockets/baileys";
import type { WhatsappConnectionStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { createAuthStateStore, type AuthStateBundle, type AuthStateStore } from "./auth-state";
import { handleInboundKeyword } from "./inbound";
import type { SendOutcome, WaStatusSnapshot } from "./provider";

/**
 * Manajer koneksi WhatsApp (Baileys) — satu instance per proses Node.
 *
 * - Hanya ada satu socket aktif untuk satu nomor pengirim.
 * - Reconnect memakai exponential backoff dan berhenti bila akun logout.
 * - QR hanya disimpan di memori dan dikirim ke klien lewat endpoint status;
 *   tidak pernah dicetak ke log.
 * - Sesi terenkripsi dibaca/ditulis lewat auth-state store.
 */

type ConnStatus = WhatsappConnectionStatus;

type WaWebVersion = [number, number, number];

const VERSION_CACHE_KEY = "__pamWhatsappWebVersionCache";
const VERSION_TTL_MS = 6 * 60 * 60 * 1000;

type Manager = {
  sock: WASocket | null;
  status: ConnStatus;
  qr: string | null;
  qrDataUrl: string | null;
  senderNumber: string | null;
  lastError: string | null;
  lastConnectedAt: Date | null;
  lastDisconnectedAt: Date | null;
  sessionUpdatedAt: Date | null;
  /** Salinan auth state di memori: dipakai saat reconnect agar tidak bergantung pada tulis disk. */
  bundle: AuthStateBundle | null;
  manualClose: boolean;
  started: boolean;
  hydrated: boolean;
  starting: Promise<void> | null;
  attempts: number;
  reconnectTimer: ReturnType<typeof setTimeout> | null;
  connectedListeners: Set<() => void>;
  statusListeners: Set<() => void>;
};

const GLOBAL_KEY = "__pamWhatsappManager";

function getManager(): Manager {
  const g = globalThis as unknown as Record<string, Manager | undefined>;
  if (!g[GLOBAL_KEY]) {
    g[GLOBAL_KEY] = {
      sock: null,
      status: "DISCONNECTED",
      qr: null,
      qrDataUrl: null,
      senderNumber: null,
      lastError: null,
      lastConnectedAt: null,
      lastDisconnectedAt: null,
      sessionUpdatedAt: null,
      bundle: null,
      manualClose: false,
      started: false,
      hydrated: false,
      starting: null,
      attempts: 0,
      reconnectTimer: null,
      connectedListeners: new Set(),
      statusListeners: new Set(),
    };
  }
  return g[GLOBAL_KEY];
}

function store(): AuthStateStore {
  return createAuthStateStore();
}

function parseVersion(value: string): WaWebVersion | null {
  const parts = value.trim().split(".").map((p) => Number.parseInt(p, 10));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  return [parts[0], parts[1], parts[2]];
}

/**
 * Versi WhatsApp Web yang dilaporkan ke server.
 *
 * Versi bawaan pustaka sering tertinggal dari versi WhatsApp Web yang berlaku;
 * saat itu terjadi, WhatsApp menolak proses pairing ("Tidak bisa login").
 * Karena itu versi diambil langsung dari `web.whatsapp.com/sw.js` dan di-cache.
 * Urutan: env `WHATSAPP_WEB_VERSION` → cache → ambil dari WhatsApp → versi pustaka.
 */
async function resolveWebVersion(fallback: WaWebVersion): Promise<WaWebVersion> {
  const fromEnv = process.env.WHATSAPP_WEB_VERSION?.trim();
  if (fromEnv) {
    const parsed = parseVersion(fromEnv);
    if (parsed) return parsed;
    console.error("[whatsapp] WHATSAPP_WEB_VERSION tidak valid:", fromEnv, "— diabaikan");
  }

  const g = globalThis as unknown as Record<string, { version: WaWebVersion; at: number } | undefined>;
  const cached = g[VERSION_CACHE_KEY];
  if (cached && Date.now() - cached.at < VERSION_TTL_MS) return cached.version;

  try {
    const mod = (await import("@whiskeysockets/baileys/lib/Utils/wa-web-version.js")) as {
      requestWaWebVersion: () => Promise<{ version?: number[] }>;
    };
    const res = await mod.requestWaWebVersion();
    const raw = res?.version;
    if (Array.isArray(raw) && raw.length === 3 && raw.every((n) => Number.isFinite(n))) {
      const version: WaWebVersion = [raw[0], raw[1], raw[2]];
      g[VERSION_CACHE_KEY] = { version, at: Date.now() };
      return version;
    }
  } catch (e) {
    console.error(
      "[whatsapp] gagal mengambil versi WhatsApp Web terbaru:",
      e instanceof Error ? e.message : "unknown"
    );
  }
  return fallback;
}

function emitStatus(m: Manager): void {
  for (const cb of m.statusListeners) {
    try {
      cb();
    } catch {
      // listener tidak boleh mengganggu koneksi
    }
  }
}

function emitConnected(m: Manager): void {
  for (const cb of m.connectedListeners) {
    try {
      cb();
    } catch {
      // abaikan
    }
  }
}

/** Daftarkan callback saat koneksi WhatsApp benar-benar terbuka. */
export function onWhatsappConnected(cb: () => void): void {
  getManager().connectedListeners.add(cb);
}

export function onWhatsappStatusChange(cb: () => void): void {
  getManager().statusListeners.add(cb);
}

async function hydrate(m: Manager): Promise<void> {
  if (m.hydrated) return;
  m.hydrated = true;
  try {
    const row = await prisma.whatsappConnection.findUnique({ where: { id: "primary" } });
    if (!row) return;
    // Status "aktif" dari DB tidak dipercaya setelah restart — hanya metadata.
    m.senderNumber = row.senderNumber ?? m.senderNumber;
    m.lastConnectedAt = row.lastConnectedAt ?? null;
    m.lastDisconnectedAt = row.lastDisconnectedAt ?? null;
    m.sessionUpdatedAt = row.sessionUpdatedAt ?? null;
    m.lastError = row.lastError ?? null;
    if (!m.sock) {
      m.status = row.status === "LOGGED_OUT" ? "LOGGED_OUT" : "DISCONNECTED";
    }
  } catch {
    // DB belum siap; status default dipakai
  }
}

async function persist(m: Manager): Promise<void> {
  try {
    const data = {
      status: m.status,
      senderNumber: m.senderNumber,
      lastError: m.lastError,
      lastConnectedAt: m.lastConnectedAt,
      lastDisconnectedAt: m.lastDisconnectedAt,
      sessionUpdatedAt: m.sessionUpdatedAt,
    };
    await prisma.whatsappConnection.upsert({
      where: { id: "primary" },
      create: { id: "primary", ...data },
      update: data,
    });
  } catch (e) {
    console.error("[whatsapp] gagal menyimpan status koneksi:", e instanceof Error ? e.message : "unknown");
  }
}

async function setStatus(
  m: Manager,
  status: ConnStatus,
  patch: Partial<Pick<Manager, "lastError">> = {}
): Promise<void> {
  m.status = status;
  if (patch.lastError !== undefined) m.lastError = patch.lastError;
  if (status !== "QR_READY") {
    m.qr = null;
    m.qrDataUrl = null;
  }
  await persist(m);
  emitStatus(m);
}

export async function getStatus(): Promise<WaStatusSnapshot> {
  const m = getManager();
  await hydrate(m);
  let hasSession = false;
  try {
    hasSession = await store().exists();
  } catch {
    hasSession = false;
  }
  let row: {
    status: ConnStatus;
    senderNumber: string | null;
    lastConnectedAt: Date | null;
    lastDisconnectedAt: Date | null;
    lastError: string | null;
  } | null = null;
  try {
    row = await prisma.whatsappConnection.findUnique({
      where: { id: "primary" },
      select: {
        status: true,
        senderNumber: true,
        lastConnectedAt: true,
        lastDisconnectedAt: true,
        lastError: true,
      },
    });
  } catch {
    row = null;
  }

  const active = m.sock !== null && m.status === "CONNECTED";
  const status: ConnStatus = active ? "CONNECTED" : m.status;
  const senderNumber = active ? m.senderNumber : (row?.senderNumber ?? m.senderNumber);
  const pickDate = (a: Date | null, b: Date | null): string | null => (a ?? b)?.toISOString() ?? null;

  return {
    status,
    senderNumber,
    qrDataUrl: status === "QR_READY" ? m.qrDataUrl : null,
    lastConnectedAt: pickDate(active ? m.lastConnectedAt : null, row?.lastConnectedAt ?? null),
    lastDisconnectedAt: pickDate(m.status === "DISCONNECTED" ? m.lastDisconnectedAt : null, row?.lastDisconnectedAt ?? null),
    lastError: active ? null : (row?.lastError ?? m.lastError),
    updatedAt: row ? null : null,
    hasSession,
  };
}

function silentLogger() {
  const noop = () => {};
  const logger: Record<string, unknown> = {
    level: "silent",
    fatal: noop,
    error: noop,
    warn: noop,
    info: noop,
    debug: noop,
    trace: noop,
  };
  logger.child = () => logger;
  return logger;
}

function extractText(msg: unknown): string {
  const m = msg as
    | {
        conversation?: string | null;
        extendedTextMessage?: { text?: string | null } | null;
        ephemeralMessage?: { message?: unknown } | null;
      }
    | null
    | undefined;
  if (!m) return "";
  if (typeof m.conversation === "string") return m.conversation;
  if (typeof m.extendedTextMessage?.text === "string") return m.extendedTextMessage.text;
  if (m.ephemeralMessage?.message) return extractText(m.ephemeralMessage.message);
  return "";
}

async function markReceipt(providerMessageId: string, kind: "DELIVERED" | "READ"): Promise<void> {
  const id = (providerMessageId ?? "").trim();
  if (id === "") return;
  const now = new Date();
  try {
    if (kind === "DELIVERED") {
      await prisma.whatsappMessageLog.updateMany({
        where: { providerMessageId: id, status: "SENT" },
        data: { status: "DELIVERED", deliveredAt: now },
      });
    } else {
      await prisma.whatsappMessageLog.updateMany({
        where: { providerMessageId: id, status: { in: ["SENT", "DELIVERED"] } },
        data: { status: "READ", readAt: now },
      });
      await prisma.whatsappMessageLog.updateMany({
        where: { providerMessageId: id, deliveredAt: null, sentAt: { not: null } },
        data: { deliveredAt: now },
      });
    }
  } catch (e) {
    console.error("[whatsapp] gagal memperbarui status pengiriman:", e instanceof Error ? e.message : "unknown");
  }
}

function clearReconnect(m: Manager): void {
  if (m.reconnectTimer) {
    clearTimeout(m.reconnectTimer);
    m.reconnectTimer = null;
  }
}

function scheduleReconnect(m: Manager, code: number | undefined, reason: string): void {
  if (m.manualClose) return;
  clearReconnect(m);
  m.attempts += 1;
  if (m.attempts > 6) {
    m.sock = null;
    void setStatus(m, "ERROR", { lastError: `Koneksi gagal berulang: ${reason}` });
    return;
  }
  const delay = Math.min(30000, 1000 * 2 ** (m.attempts - 1));
  m.lastError = `Koneksi terputus (${code ?? "?"}): ${reason}. Mencoba lagi dalam ${Math.round(delay / 1000)} detik.`;
  m.sock = null;
  void (async () => {
    await setStatus(m, "CONNECTING");
    m.reconnectTimer = setTimeout(() => {
      m.reconnectTimer = null;
      if (m.manualClose) return;
      void startSocket(m).catch((e) => {
        console.error("[whatsapp] reconnect gagal:", e instanceof Error ? e.message : "unknown");
      });
    }, delay);
  })();
}

async function startSocket(m: Manager): Promise<void> {
  if (m.starting) return m.starting;
  const run = (async () => {
    clearReconnect(m);
    m.manualClose = false;
    await hydrate(m);
    if (m.sock && m.status === "CONNECTED") return;

    const baileys = await import("@whiskeysockets/baileys");
    const { makeWASocket, initAuthCreds, Browsers, DisconnectReason, jidNormalizedUser } = baileys;
    const defaults = (await import("@whiskeysockets/baileys/lib/Defaults/index.js")) as {
      DEFAULT_CONNECTION_CONFIG?: { version?: WaWebVersion };
    };
    const fallbackVersion = defaults.DEFAULT_CONNECTION_CONFIG?.version ?? [2, 3000, 1058448691];
    const webVersion = await resolveWebVersion(fallbackVersion);
    console.log("[whatsapp] memakai versi WhatsApp Web:", webVersion.join("."));

    const authStore = store();
    let bundle: AuthStateBundle | null = m.bundle;
    if (!bundle) {
      try {
        bundle = await authStore.load();
      } catch (e) {
        // Sesi rusak/tidak bisa didekripsi: mulai sesi baru, jangan menebak kunci.
        console.error("[whatsapp] sesi tersimpan tidak dapat dibaca:", e instanceof Error ? e.message : "unknown");
        bundle = null;
      }
    }
    if (!bundle) {
      bundle = { creds: initAuthCreds() as unknown as AuthStateBundle["creds"], keys: {} };
      try {
        await authStore.save(bundle);
      } catch (e) {
        console.error("[whatsapp] gagal menyimpan sesi baru:", e instanceof Error ? e.message : "unknown");
      }
    }

    const current = bundle;
    m.bundle = current;
    const saveBundle = async () => {
      if (m.manualClose && m.status === "LOGGED_OUT") return;
      m.bundle = current;
      try {
        await authStore.save(current);
        m.sessionUpdatedAt = new Date();
      } catch (e) {
        console.error("[whatsapp] gagal menyimpan sesi:", e instanceof Error ? e.message : "unknown");
      }
    };

    const auth: AuthenticationState = {
      creds: current.creds as unknown as AuthenticationCreds,
      keys: {
        get: (type, ids) => {
          const bucket = current.keys[type] ?? {};
          const out: Record<string, unknown> = {};
          for (const id of ids) {
            if (bucket[id] !== undefined) out[id] = bucket[id];
          }
          return out as never;
        },
        set: (data) => {
          for (const [type, entries] of Object.entries(data as Record<string, Record<string, unknown>>)) {
            const bucket = current.keys[type] ?? {};
            for (const [id, value] of Object.entries(entries)) {
              if (value === null || value === undefined) delete bucket[id];
              else bucket[id] = value;
            }
            current.keys[type] = bucket;
          }
          return saveBundle();
        },
        clear: () => {
          current.keys = {};
          return saveBundle();
        },
      },
    };

    if (m.status !== "CONNECTING") {
      await setStatus(m, "CONNECTING", { lastError: null });
    }

    let sock: WASocket;
    try {
      sock = makeWASocket({
        auth,
        version: webVersion,
        logger: silentLogger() as never,
        printQRInTerminal: false,
        browser: Browsers.ubuntu("Chrome"),
        markOnlineOnConnect: false,
        syncFullHistory: false,
        generateHighQualityLinkPreview: false,
        getMessage: async () => undefined,
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "tidak diketahui";
      await setStatus(m, "ERROR", { lastError: `Gagal memulai koneksi: ${msg}` });
      return;
    }
    m.sock = sock;
    m.attempts = 0;

    sock.ev.on("creds.update", () => {
      void saveBundle();
    });

    sock.ev.on("connection.update", (update) => {
      void (async () => {
        try {
          if (update.qr) {
            console.log("[whatsapp] QR baru diterbitkan, menunggu dipindai");
            m.qr = update.qr;
            try {
              const QRCode = (await import("qrcode")).default;
              m.qrDataUrl = await QRCode.toDataURL(update.qr, { width: 320, margin: 2, errorCorrectionLevel: "M" });
            } catch {
              m.qrDataUrl = null;
            }
            await setStatus(m, "QR_READY", { lastError: null });
            return;
          }

          if (update.connection === "open") {
            const rawId = sock.user?.id ?? "";
            const normalized = rawId ? jidNormalizedUser(rawId) : "";
            const digits = normalized.split("@")[0]?.split(":")[0] ?? "";
            m.senderNumber = digits || null;
            m.lastConnectedAt = new Date();
            m.lastDisconnectedAt = null;
            m.attempts = 0;
            m.qr = null;
            m.qrDataUrl = null;
            await setStatus(m, "CONNECTED", { lastError: null });
            await saveBundle();
            emitConnected(m);
            return;
          }

          if (update.connection === "close") {
            const err = update.lastDisconnect?.error as
              | {
                  output?: { statusCode?: number; payload?: { message?: string; error?: string; errorCode?: number } };
                  message?: string;
                  data?: unknown;
                }
              | undefined;
            const code = err?.output?.statusCode;
            const reason =
              err?.output?.payload?.message ??
              err?.output?.payload?.error ??
              err?.message ??
              (update.lastDisconnect ? "koneksi ditutup" : "koneksi ditutup tanpa keterangan");
            // Diagnostik: kode + alasan saja; QR dan kredensial tidak pernah dicetak.
            console.error(
              "[whatsapp] koneksi ditutup:",
              JSON.stringify({
                code: code ?? null,
                reason: reason.slice(0, 200),
                errorCode: err?.output?.payload?.errorCode ?? null,
                paired: Boolean(sock.authState.creds.registered),
              })
            );
            if (m.sock === sock) m.sock = null;

            if (m.manualClose) {
              return;
            }
            if (code === DisconnectReason.loggedOut) {
              try {
                await authStore.clear();
              } catch {
                // abaikan
              }
              m.bundle = null;
              m.senderNumber = null;
              m.lastDisconnectedAt = new Date();
              await setStatus(m, "LOGGED_OUT", { lastError: "Sesi WhatsApp telah keluar. Silakan hubungkan ulang dengan scan QR." });
              return;
            }
            if (code === DisconnectReason.restartRequired) {
              scheduleReconnect(m, code, "perlu memulai ulang koneksi");
              return;
            }
            if (code === DisconnectReason.forbidden) {
              m.senderNumber = null;
              m.lastDisconnectedAt = new Date();
              await setStatus(m, "ERROR", {
                lastError: "WhatsApp menolak koneksi (403). Coba mulai sesi baru lalu pindai QR lagi.",
              });
              return;
            }
            if (code === DisconnectReason.connectionReplaced) {
              m.lastDisconnectedAt = new Date();
              await setStatus(m, "DISCONNECTED", {
                lastError: "Koneksi diambil alih perangkat lain untuk nomor yang sama.",
              });
              return;
            }
            scheduleReconnect(m, code, reason);
          }
        } catch (e) {
          console.error("[whatsapp] pemrosesan update koneksi gagal:", e instanceof Error ? e.message : "unknown");
        }
      })();
    });

    sock.ev.on("messages.update", (updates) => {
      for (const u of updates) {
        const id = u.key?.id;
        const status = typeof u.update?.status === "number" ? u.update.status : null;
        if (!id || status === null) continue;
        if (status >= 4) void markReceipt(id, "READ");
        else if (status === 3) void markReceipt(id, "DELIVERED");
      }
    });

    sock.ev.on("message-receipt.update", (receipts) => {
      for (const r of receipts) {
        const id = r.key?.id;
        if (!id) continue;
        const rc = r.receipt as { receiptTimestamp?: number | null; readTimestamp?: number | null; playedTimestamp?: number | null } | undefined;
        if (rc?.readTimestamp || rc?.playedTimestamp) void markReceipt(id, "READ");
        else if (rc?.receiptTimestamp) void markReceipt(id, "DELIVERED");
      }
    });

    sock.ev.on("messages.upsert", (event) => {
      if (event.type !== "notify") return;
      void (async () => {
        for (const msg of event.messages) {
          try {
            if (msg.key?.fromMe) continue;
            const jid = msg.key?.remoteJid ?? "";
            if (!jid.endsWith("@s.whatsapp.net")) continue;
            const digits = jid.split("@")[0]?.split(":")[0] ?? "";
            const text = extractText(msg.message);
            if (!digits || !text) continue;
            const result = await handleInboundKeyword(digits, text);
            if (result.reply && sock.user) {
              await sock.sendMessage(jid, { text: result.reply });
            }
          } catch (e) {
            console.error("[whatsapp] gagal memproses pesan masuk:", e instanceof Error ? e.message : "unknown");
          }
        }
      })();
    });
  })();

  m.starting = run.finally(() => {
    m.starting = null;
  });
  return m.starting;
}

export async function connect(options: { fresh?: boolean } = {}): Promise<WaStatusSnapshot> {
  const m = getManager();
  await hydrate(m);
  if (options.fresh) {
    clearReconnect(m);
    m.manualClose = true;
    if (m.sock) {
      try {
        m.sock.end(undefined);
      } catch {
        // abaikan
      }
      m.sock = null;
    }
    try {
      await store().clear();
    } catch {
      // abaikan
    }
    m.bundle = null;
    m.manualClose = false;
    m.attempts = 0;
    m.senderNumber = null;
  }
  if (m.status === "CONNECTED" && m.sock) return getStatus();
  await startSocket(m).catch(async (e) => {
    const msg = e instanceof Error ? e.message : "tidak diketahui";
    await setStatus(m, "ERROR", { lastError: `Gagal memuat modul WhatsApp: ${msg}` });
  });
  return getStatus();
}

export async function reconnect(): Promise<WaStatusSnapshot> {
  const m = getManager();
  await hydrate(m);
  clearReconnect(m);
  m.manualClose = false;
  if (m.sock) {
    try {
      m.sock.end(undefined);
    } catch {
      // abaikan
    }
    m.sock = null;
  }
  m.attempts = 0;
  await startSocket(m).catch(async (e) => {
    const msg = e instanceof Error ? e.message : "tidak diketahui";
    await setStatus(m, "ERROR", { lastError: `Gagal menghubungkan ulang: ${msg}` });
  });
  return getStatus();
}

export async function disconnect(): Promise<WaStatusSnapshot> {
  const m = getManager();
  await hydrate(m);
  clearReconnect(m);
  m.manualClose = true;
  if (m.sock) {
    try {
      m.sock.end(undefined);
    } catch {
      // abaikan
    }
    m.sock = null;
  }
  m.qr = null;
  m.qrDataUrl = null;
  m.lastDisconnectedAt = new Date();
  await setStatus(m, "DISCONNECTED", { lastError: null });
  return getStatus();
}

export async function logout(): Promise<WaStatusSnapshot> {
  const m = getManager();
  await hydrate(m);
  clearReconnect(m);
  m.manualClose = true;
  const sock = m.sock;
  m.sock = null;
  if (sock) {
    try {
      await sock.logout();
    } catch {
      // logout tetap dianggap selesai bila socket sudah tidak aktif
    }
  }
  try {
    await store().clear();
  } catch {
    // abaikan
  }
  m.bundle = null;
  m.senderNumber = null;
  m.qr = null;
  m.qrDataUrl = null;
  m.lastDisconnectedAt = new Date();
  await setStatus(m, "LOGGED_OUT", { lastError: null });
  return getStatus();
}

export async function sendText(normalizedPhone: string, text: string): Promise<SendOutcome> {
  const m = getManager();
  await hydrate(m);
  const sock = m.sock;
  if (!sock || m.status !== "CONNECTED") {
    return { ok: false, code: "NOT_CONNECTED", error: "WhatsApp belum terhubung." };
  }
  const jid = `${normalizedPhone}@s.whatsapp.net`;
  try {
    const sent = await sock.sendMessage(jid, { text });
    const id = sent?.key?.id;
    if (!id) {
      return { ok: false, code: "UNKNOWN", error: "WhatsApp tidak mengembalikan ID pesan; status pengiriman tidak dapat dipastikan." };
    }
    return { ok: true, providerMessageId: id };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Gagal mengirim pesan.";
    const uncertain = /timed? ?out|timeout|connection closed|not connected|socket|econnreset/i.test(msg);
    return {
      ok: false,
      code: uncertain ? "UNKNOWN" : "FAILED",
      error: uncertain
        ? "Koneksi terputus saat mengirim; status pesan tidak dapat dipastikan."
        : msg.slice(0, 300),
    };
  }
}

/** Inisialisasi awal: pulihkan sesi tersimpan bila ada, atau tandai terputus. */
export async function initManager(): Promise<void> {
  const m = getManager();
  if (m.started) return;
  m.started = true;
  await hydrate(m);
  let hasSession = false;
  try {
    hasSession = await store().exists();
  } catch {
    hasSession = false;
  }
  if (hasSession) {
    m.manualClose = false;
    void startSocket(m).catch((e) => {
      console.error("[whatsapp] pemulihan sesi gagal:", e instanceof Error ? e.message : "unknown");
    });
  } else if (m.status !== "LOGGED_OUT") {
    await setStatus(m, "DISCONNECTED");
  }
}
