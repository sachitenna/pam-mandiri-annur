export type ActionState = {
  error?: string;
  success?: string;
};

export const emptyAction: ActionState = {};

/** Ubah error teknis menjadi pesan yang bisa dibaca pengguna. */
export function humanizeError(e: unknown): string {
  if (e instanceof Error) {
    if (e.message === "FORBIDDEN") return "Anda tidak berhak melakukan tindakan ini.";
    if (e.message === "UNAUTHENTICATED") return "Sesi berakhir. Silakan masuk kembali.";
    if (e.message.startsWith("VALIDATION:")) return e.message.slice(11).trim();
    if (e.message.startsWith("CONFLICT:")) return e.message.slice(9).trim();
    if (e.message.startsWith("NOT_FOUND:")) return e.message.slice(10).trim();
    if (e.message.includes("Unique constraint")) return "Data dengan kode yang sama sudah ada.";
    // Kolom angka di database bertipe INT4: nilai di luar ±2,1 miliar ditolak Postgres.
    if (e.message.includes("Unable to fit integer value") || e.message.includes("P2020")) {
      return "Angka terlalu besar untuk disimpan. Maksimal 2.147.483.647.";
    }
  }
  console.error("[action] error:", e);
  return "Terjadi kesalahan. Perubahan tidak disimpan.";
}
