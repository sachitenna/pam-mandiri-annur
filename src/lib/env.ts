/**
 * Validasi konfigurasi environment saat startup.
 *
 * Tujuan: production harus GAGAL CEPAT bila secret wajib tidak valid, bukan
 * diam-diam jalan dengan nilai lemah atau fallback contoh. Pesan error hanya
 * menyebut NAMA variabel — tidak pernah nilainya.
 *
 * Modul ini murni supaya bisa diuji tanpa database.
 */

export type EnvLike = Record<string, string | undefined>;

const WEAK_SECRETS = new Set([
  "secret",
  "changeme",
  "change-me",
  "ganti-dengan-sandi-kuat",
  "dev",
  "development",
  "password",
  "test",
  "12345678901234567890123456789012",
]);

/**
 * Penanda placeholder/instruksi yang pernah dipakai di .env.example atau
 * ditulis manual. Dicocokkan case-insensitive HANYA sebagai substring yang
 * sangat spesifik (bukan kata umum) supaya secret acak valid tetap lolos.
 */
const PLACEHOLDER_MARKERS = [
  "ganti_",
  "ganti-",
  "ganti ",
  "change_me",
  "change-me",
  "replace_me",
  "replace-me",
  "your_",
  "your-",
  "your ",
  "example",
  "contoh",
  "placeholder",
  "isi_di_sini",
  "minimal_32",
  "minimal 32",
  "hex_64",
  "hex 64",
  "<",
  ">",
];

/** Nilai yang jelas berupa teks instruksi, bukan secret acak. */
export function isPlaceholderSecret(value: string): boolean {
  const v = value.trim().toLowerCase();
  if (v.length === 0) return true;
  if (WEAK_SECRETS.has(v)) return true;
  return PLACEHOLDER_MARKERS.some((m) => v.includes(m));
}

/** Bentuk yang tidak mungkin secret acak: satu karakter diulang semua. */
function constantValue(value: string): boolean {
  return new Set(value).size === 1;
}

function weak(value: string): boolean {
  return isPlaceholderSecret(value) || constantValue(value.trim());
}

function dbName(url: string): string {
  return url.split("?")[0].split("/").pop() ?? "";
}

/**
 * Kembalikan daftar masalah konfigurasi. Kosong berarti aman.
 * `production=true` memakai aturan ketat; mode lain hanya memeriksa hal dasar.
 */
export function configProblems(env: EnvLike = process.env, production = env.NODE_ENV === "production"): string[] {
  const problems: string[] = [];

  const dbUrl = env.DATABASE_URL?.trim() ?? "";
  if (!dbUrl) {
    problems.push("DATABASE_URL wajib diisi.");
  } else if (!/^postgres(ql)?:\/\//i.test(dbUrl)) {
    problems.push("DATABASE_URL harus berupa URL PostgreSQL (postgresql://...).");
  } else if (production && dbName(dbUrl).endsWith("_test")) {
    problems.push("DATABASE_URL menunjuk database _test di environment production.");
  }

  const sessionSecret = env.SESSION_SECRET?.trim() ?? "";
  if (!sessionSecret) {
    problems.push("SESSION_SECRET wajib diisi.");
  } else if (sessionSecret.length < 32) {
    problems.push("SESSION_SECRET minimal 32 karakter.");
  } else if (weak(sessionSecret)) {
    problems.push(
      "SESSION_SECRET masih berupa nilai contoh/placeholder; buat nilai acak baru (mis. openssl rand -base64 48).",
    );
  }

  if (production) {
    const appUrl = env.APP_URL?.trim() ?? "";
    if (!appUrl) {
      problems.push("APP_URL wajib diisi (HTTPS) di production.");
    } else if (!/^https:\/\//i.test(appUrl)) {
      problems.push("APP_URL harus HTTPS di production.");
    }

    const waKey = env.WHATSAPP_SESSION_KEY?.trim() ?? "";
    if (!waKey) {
      problems.push("WHATSAPP_SESSION_KEY wajib diisi di production (buat dengan openssl rand -hex 32).");
    } else if (waKey.length < 32) {
      problems.push("WHATSAPP_SESSION_KEY minimal 32 karakter.");
    } else if (weak(waKey)) {
      problems.push(
        "WHATSAPP_SESSION_KEY masih berupa nilai contoh/placeholder; buat nilai acak baru dengan openssl rand -hex 32.",
      );
    }

    if (env.PAM_TEST_HARNESS === "1") {
      problems.push("PAM_TEST_HARNESS=1 tidak boleh aktif di production.");
    }
  }

  return problems;
}

/**
 * Dipanggil saat startup runtime Node. Di production: lempar error (proses
 * berhenti). Di luar production: cetak peringatan saja, jangan halangi dev.
 */
export function assertConfigOrThrow(env: EnvLike = process.env): void {
  const production = env.NODE_ENV === "production";
  const problems = configProblems(env, production);
  if (problems.length === 0) return;

  const message = `Konfigurasi environment tidak valid:\n- ${problems.join("\n- ")}`;
  if (production) throw new Error(message);
  console.warn(`[env] PERINGATAN (bukan production, server tetap jalan):\n- ${problems.join("\n- ")}`);
}
