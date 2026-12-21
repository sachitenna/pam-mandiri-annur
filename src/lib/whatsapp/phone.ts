/**
 * Normalisasi nomor telepon Indonesia untuk WhatsApp.
 *
 * Aturan (tanpa menebak nomor):
 * - Hanya nomor Indonesia yang diterima (prefix 62 / 0).
 * - Spasi, titik, strip, dan tanda kurung dibuang.
 * - 081234567890  -> 6281234567890
 * - +6281234567890 -> 6281234567890
 * - 6281234567890  -> 6281234567890
 * - Nomor yang tidak sesuai aturan ditolak, bukan ditebak.
 */

export const WA_PHONE_HINT =
  "Gunakan nomor Indonesia, contoh 081234567890 atau 6281234567890.";

export type PhoneNormalization =
  | { ok: true; normalized: string; jid: string }
  | { ok: false; reason: string };

export function normalizePhone(raw: string | null | undefined): PhoneNormalization {
  const input = (raw ?? "").trim();
  if (input === "") {
    return { ok: false, reason: "Nomor telepon belum tersedia." };
  }

  // Buang pemisah yang lazim ditulis manusia. Karakter lain dianggap tidak valid.
  const cleaned = input.replace(/[\s.\-()]/g, "");
  if (!/^\+?\d+$/.test(cleaned)) {
    return { ok: false, reason: "Nomor mengandung karakter yang tidak valid." };
  }

  let digits = cleaned.startsWith("+") ? cleaned.slice(1) : cleaned;

  if (digits.startsWith("62")) {
    // sudah format internasional
  } else if (digits.startsWith("0")) {
    digits = `62${digits.slice(1)}`;
  } else {
    return {
      ok: false,
      reason: "Nomor harus diawali 08, +62, atau 62 untuk nomor Indonesia.",
    };
  }

  // Nomor seluler Indonesia: 62 + 8xx + 7-10 digit pelanggan.
  if (!/^628[1-9]\d{6,10}$/.test(digits)) {
    return { ok: false, reason: "Panjang atau format nomor tidak sesuai nomor seluler Indonesia." };
  }

  return { ok: true, normalized: digits, jid: `${digits}@s.whatsapp.net` };
}

/** Tampilan ramah: 6281234567890 -> 0812-3456-7890 (best effort, tanpa mengubah data). */
export function displayPhone(raw: string | null | undefined): string {
  const n = normalizePhone(raw);
  if (!n.ok) return (raw ?? "").trim() || "-";
  const local = `0${n.normalized.slice(2)}`;
  const parts = local.match(/^0(\d{3})(\d{3,4})(\d{0,4}).*$/);
  if (!parts) return local;
  return `0${parts[1]}-${parts[2]}${parts[3] ? `-${parts[3]}` : ""}`;
}

/** Cari pelanggan berdasarkan nomor yang sudah dinormalisasi (dipakai untuk keyword STOP). */
export function samePhone(a: string | null | undefined, b: string | null | undefined): boolean {
  const na = normalizePhone(a);
  const nb = normalizePhone(b);
  return na.ok && nb.ok && na.normalized === nb.normalized;
}

/** Kata kunci opt-out yang diterima dari pesan masuk pelanggan. */
export const OPT_OUT_KEYWORDS = ["STOP", "BERHENTI", "UNSUB", "UNSUBSCRIBE", "JANGAN KIRIM"];
export const OPT_IN_KEYWORDS = ["MULAI", "LANJUT", "YA", "START", "AKTIFKAN"];

export function matchKeyword(text: string | null | undefined, keywords: string[]): boolean {
  const t = (text ?? "").trim().toUpperCase().replace(/[.!]+$/g, "");
  return t !== "" && keywords.includes(t);
}
