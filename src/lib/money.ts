/**
 * Util uang. Semua nominal adalah integer Rupiah penuh.
 * Tidak ada floating point di jalur perhitungan uang.
 */

export function formatRupiah(value: number): string {
  const n = Math.round(value);
  const sign = n < 0 ? "-" : "";
  const digits = Math.abs(n).toString();
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${sign}Rp${grouped}`;
}

export function parseRupiah(input: string): number | null {
  const cleaned = input.replace(/[^\d-]/g, "");
  if (cleaned === "" || cleaned === "-") return null;
  const n = Number.parseInt(cleaned, 10);
  if (!Number.isSafeInteger(n)) return null;
  return n;
}

/** Persen dari integer, dibulatkan ke Rupiah terdekat (half up). */
export function percentOf(amount: number, percent: number): number {
  if (percent === 0) return 0;
  return Math.round((amount * percent) / 100);
}

export function formatTanggal(d: Date | string): string {
  const date = typeof d === "string" ? new Date(d) : d;
  const dd = String(date.getDate()).padStart(2, "0");
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}/${date.getFullYear()}`;
}

export function formatTanggalWaktu(d: Date | string): string {
  const date = typeof d === "string" ? new Date(d) : d;
  const hh = String(date.getHours()).padStart(2, "0");
  const mi = String(date.getMinutes()).padStart(2, "0");
  return `${formatTanggal(date)} ${hh}:${mi}`;
}

export const NAMA_BULAN = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];
