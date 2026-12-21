import "server-only";

import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * Enkripsi kredensial sesi WhatsApp (auth state Baileys) dengan AES-256-GCM.
 *
 * - Kunci diambil dari env WHATSAPP_SESSION_KEY (hex 64 / base64 32 byte).
 * - Bila tidak diset, diturunkan dari SESSION_SECRET via SHA-256 dengan label tetap
 *   (tetap tidak pernah memakai kunci kosong/lemah).
 * - Payload disimpan sebagai file di folder server yang tidak dapat diakses publik.
 */

const FILE_MAGIC = "PAMWA1";

function loadKey(): Buffer {
  const raw = (process.env.WHATSAPP_SESSION_KEY ?? "").trim();
  if (raw !== "") {
    if (/^[0-9a-fA-F]{64}$/.test(raw)) return Buffer.from(raw, "hex");
    try {
      const b = Buffer.from(raw, "base64");
      if (b.length === 32) return b;
    } catch {
      // jatuh ke fallback
    }
    // Kunci ada tapi formatnya salah: hash agar tetap 32 byte deterministik.
    return createHash("sha256").update(`pam-wa-key:${raw}`).digest();
  }
  const secret = (process.env.SESSION_SECRET ?? "").trim();
  if (secret === "") {
    throw new Error("WHATSAPP_SESSION_KEY belum diatur; sesi WhatsApp tidak dapat dienkripsi.");
  }
  return createHash("sha256").update(`pam-wa-session:${secret}`).digest();
}

export function encryptBuffer(plain: Buffer, aad: string): Buffer {
  const key = loadKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(aad, "utf8"));
  const ciphertext = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([Buffer.from(FILE_MAGIC, "ascii"), iv, tag, ciphertext]);
}

export function decryptBuffer(payload: Buffer, aad: string): Buffer {
  const magic = Buffer.from(FILE_MAGIC, "ascii");
  if (payload.length < magic.length + 12 + 16 || !payload.subarray(0, magic.length).equals(magic)) {
    throw new Error("Format file sesi WhatsApp tidak dikenali.");
  }
  const key = loadKey();
  const iv = payload.subarray(magic.length, magic.length + 12);
  const tag = payload.subarray(magic.length + 12, magic.length + 28);
  const ciphertext = payload.subarray(magic.length + 28);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAAD(Buffer.from(aad, "utf8"));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}
