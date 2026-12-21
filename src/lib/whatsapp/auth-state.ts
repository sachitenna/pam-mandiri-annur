import "server-only";

import { promises as fs } from "node:fs";
import path from "node:path";
import { decryptBuffer, encryptBuffer } from "./crypto";

/**
 * Penyimpanan auth state Baileys yang terenkripsi (AES-256-GCM) dalam satu file
 * di folder server non-publik.
 *
 * - Tidak memakai useMultiFileAuthState: semua kredensial (creds + signal keys)
 *   disimpan sebagai satu blob terenkripsi.
 * - Penulisan atomic (tmp + rename) agar crash tidak merusak sesi.
 * - Tidak ada QR/kredensial yang dicetak ke log.
 */

export type AuthCredsLike = Record<string, unknown>;
export type AuthKeyMap = Record<string, Record<string, unknown>>;

export type AuthStateBundle = {
  creds: AuthCredsLike;
  keys: AuthKeyMap;
};

export type AuthStateStore = {
  load: () => Promise<AuthStateBundle | null>;
  save: (bundle: AuthStateBundle) => Promise<void>;
  clear: () => Promise<void>;
  exists: () => Promise<boolean>;
};

const FILE_NAME = "primary.auth.enc";
const AAD = "pam-mandiri-annur:whatsapp-auth:v1";

export function sessionDir(): string {
  const fromEnv = (process.env.WHATSAPP_SESSION_DIR ?? "").trim();
  return fromEnv !== "" ? path.resolve(fromEnv) : path.join(process.cwd(), "storage", "whatsapp-session");
}

function sessionFile(): string {
  return path.join(sessionDir(), FILE_NAME);
}

// Penulisan sesi diserialkan: creds.update dan keys.set bisa terpanggil hampir
// bersamaan, dan di Windows dua rename ke path yang sama bisa gagal (EPERM).
let writeChain: Promise<void> = Promise.resolve();
const RENAME_RETRY_CODES = new Set(["EPERM", "EBUSY", "EACCES"]);

async function renameWithRetry(from: string, to: string): Promise<void> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      await fs.rename(from, to);
      return;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code ?? "";
      if (!RENAME_RETRY_CODES.has(code) || attempt === 4) throw e;
      await new Promise((resolve) => setTimeout(resolve, 40 * (attempt + 1)));
    }
  }
}

export function createAuthStateStore(): AuthStateStore {
  return {
    async exists() {
      try {
        await fs.access(sessionFile());
        return true;
      } catch {
        return false;
      }
    },
    async load() {
      try {
        const raw = await fs.readFile(sessionFile());
        const text = decryptBuffer(raw, AAD).toString("utf8");
        // Kredensial Baileys berisi Buffer/Uint8Array. Tanpa reviver BufferJSON,
        // nilai tersebut kembali sebagai objek biasa dan handshake gagal.
        const { BufferJSON } = await import("@whiskeysockets/baileys");
        const parsed = JSON.parse(text, BufferJSON.reviver) as { creds?: AuthCredsLike; keys?: AuthKeyMap };
        if (!parsed || typeof parsed !== "object" || !parsed.creds) return null;
        return { creds: parsed.creds, keys: parsed.keys ?? {} };
      } catch (e) {
        const code = (e as NodeJS.ErrnoException).code;
        if (code === "ENOENT") return null;
        throw e;
      }
    },
    async save(bundle) {
      const dir = sessionDir();
      await fs.mkdir(dir, { recursive: true });
      // BufferJSON.replacer menyimpan Buffer/Uint8Array secara utuh; JSON polos
      // akan merusaknya sehingga sesi tidak bisa dipakai ulang setelah restart.
      const { BufferJSON } = await import("@whiskeysockets/baileys");
      const text = JSON.stringify({ creds: bundle.creds, keys: bundle.keys }, BufferJSON.replacer);
      const payload = encryptBuffer(Buffer.from(text, "utf8"), AAD);
      const target = sessionFile();
      const run = writeChain.then(async () => {
        const tmp = `${target}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
        await fs.writeFile(tmp, payload, { mode: 0o600 });
        try {
          await renameWithRetry(tmp, target);
        } catch (e) {
          await fs.unlink(tmp).catch(() => {});
          throw e;
        }
      });
      writeChain = run.catch(() => {});
      await run;
    },
    async clear() {
      try {
        await fs.unlink(sessionFile());
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
      }
    },
  };
}
