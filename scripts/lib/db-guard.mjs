/**
 * Guard database fail-closed untuk script demo/seed/reset/smoke.
 *
 * Prinsip:
 * - Tidak pernah menebak target. DATABASE_URL wajib ada; kalau tidak, script berhenti.
 * - Target selalu dicetak (host, port, nama database) TANPA user/password.
 * - Default hanya mengizinkan database yang namanya berakhiran `_test`.
 *   Pengecualian harus eksplisit dan ganda: ALLOW_NON_TEST_DB=1 DAN
 *   ALLOW_NON_TEST_DB_NAME harus persis sama dengan nama database. Salah ketik
 *   satu karakter tetap ditolak.
 * - assertNoProductionDatabase() menolak nama yang mengandung "prod" atau
 *   persis "pam_mandiri_annur" TANPA jalur bypass, untuk script destruktif.
 * - confirmDestructive() meminta pengetikan ulang nama database di TTY.
 *   Di non-TTY, operasi destruktif hanya lanjut bila bypass eksplisit aktif.
 *
 * Catatan desain: guard dipanggil sebelum query/perintah DB pertama. Import
 * statis @prisma/client tidak membuka koneksi (Prisma connect bersifat lazy),
 * tetapi beberapa script memakai dynamic import setelah guard untuk urutan
 * yang paling ketat.
 */
import readline from "node:readline/promises";

const TEST_SUFFIX = "_test";
const PRODUCTION_DB_NAME = "pam_mandiri_annur";

function die(message, hint) {
  console.error(`\n[db-guard] DITOLAK: ${message}`);
  if (hint) console.error(`[db-guard] ${hint}`);
  process.exit(1);
}

/** Ambil DATABASE_URL mentah; gagal bila kosong. Jangan pernah mencetaknya. */
export function requireDatabaseUrl() {
  const raw = process.env.DATABASE_URL;
  if (!raw || !raw.trim()) {
    die(
      "DATABASE_URL tidak diset.",
      "Set DATABASE_URL ke database uji, mis. postgresql://...@localhost:55432/pam_mandiri_annur_test"
    );
  }
  return raw.trim();
}

/**
 * Parse DATABASE_URL murni (tanpa process.exit) supaya bisa diuji langsung.
 * Mengembalikan { ok: true, target } atau { ok: false, error, hint }.
 * Target tidak pernah memuat user/password.
 */
export function parseDatabaseUrl(raw) {
  if (typeof raw !== "string" || !raw.trim()) {
    return {
      ok: false,
      error: "DATABASE_URL tidak diset.",
      hint: "Set DATABASE_URL ke database uji, mis. postgresql://...@localhost:55432/pam_mandiri_annur_test",
    };
  }
  let url;
  try {
    url = new URL(raw.trim());
  } catch {
    return { ok: false, error: "DATABASE_URL bukan URL yang valid." };
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    return {
      ok: false,
      error: `DATABASE_URL memakai protokol "${url.protocol}", bukan postgres/postgresql.`,
    };
  }
  let database = "";
  try {
    database = decodeURIComponent(url.pathname.replace(/^\/+/, ""));
  } catch {
    return { ok: false, error: "nama database pada DATABASE_URL tidak dapat dibaca." };
  }
  if (!database) {
    return { ok: false, error: "DATABASE_URL tidak memuat nama database di path." };
  }
  return {
    ok: true,
    target: {
      host: url.hostname || "localhost",
      port: url.port || "5432",
      database,
      isTest: database.endsWith(TEST_SUFFIX),
    },
  };
}

/** Parse target dari DATABASE_URL. Tidak mengembalikan/mencetak password. */
export function getTarget() {
  const parsed = parseDatabaseUrl(requireDatabaseUrl());
  if (!parsed.ok) die(parsed.error, parsed.hint);
  return parsed.target;
}

/**
 * Evaluasi murni: apakah target boleh ditulis oleh seed/demo script?
 * Aturan sama dengan assertTestTarget, tetapi mengembalikan hasil alih-alih exit.
 * Urutan: parse -> tolak produksi -> wajib _test / bypass ganda eksplisit.
 */
export function classifyTarget(raw, env = process.env) {
  const parsed = parseDatabaseUrl(raw);
  if (!parsed.ok) return parsed;
  const target = parsed.target;
  if (isProductionDatabase(target.database)) {
    return {
      ok: false,
      target,
      error: `database "${target.database}" terdeteksi sebagai database produksi.`,
      hint: "Script ini tidak boleh dijalankan di database produksi; tidak ada bypass.",
    };
  }
  if (target.isTest) return { ok: true, target, bypass: false };
  const bypass =
    env.ALLOW_NON_TEST_DB === "1" && env.ALLOW_NON_TEST_DB_NAME === target.database;
  if (bypass) return { ok: true, target, bypass: true };
  return {
    ok: false,
    target,
    error: `database "${target.database}" bukan database uji (harus berakhiran "${TEST_SUFFIX}").`,
    hint: `Untuk mengizinkan secara eksplisit: set ALLOW_NON_TEST_DB=1 DAN ALLOW_NON_TEST_DB_NAME=${target.database}`,
  };
}

/** Cetak target tanpa kredensial. */
export function printTarget(target = getTarget()) {
  const kind = target.isTest ? "test" : "NON-TEST";
  console.log(`[db-guard] target DB -> ${target.host}:${target.port}/${target.database} (${kind})`);
  return target;
}

function nonTestBypassActive(target) {
  return (
    process.env.ALLOW_NON_TEST_DB === "1" &&
    process.env.ALLOW_NON_TEST_DB_NAME === target.database
  );
}

/** Nama database dianggap produksi: mengandung "prod" atau persis nama produksi. */
export function isProductionDatabase(name) {
  const n = String(name ?? "").toLowerCase();
  return n.includes("prod") || n === PRODUCTION_DB_NAME;
}

/**
 * Tolak database produksi tanpa jalur bypass. Berlaku untuk script destruktif.
 */
export function assertNoProductionDatabase(target = getTarget()) {
  if (isProductionDatabase(target.database)) {
    die(
      `database "${target.database}" terdeteksi sebagai database produksi.`,
      "Script ini tidak boleh dijalankan di database produksi; tidak ada bypass."
    );
  }
  return target;
}

/**
 * Wajib database uji (`_test`), kecuali bypass ganda yang eksplisit.
 */
export function assertTestTarget(target = getTarget()) {
  if (target.isTest) return target;
  if (nonTestBypassActive(target)) {
    console.warn(
      `[db-guard] PERINGATAN: database "${target.database}" bukan database uji, ` +
        "tetapi diizinkan eksplisit via ALLOW_NON_TEST_DB=1 + ALLOW_NON_TEST_DB_NAME."
    );
    return target;
  }
  die(
    `database "${target.database}" bukan database uji (harus berakhiran "${TEST_SUFFIX}").`,
    `Untuk mengizinkan secara eksplisit: set ALLOW_NON_TEST_DB=1 DAN ALLOW_NON_TEST_DB_NAME=${target.database}`
  );
}

/**
 * Konfirmasi manual untuk operasi destruktif.
 * - TTY: pengguna harus mengetik ulang nama database persis.
 * - Non-TTY: hanya lanjut bila bypass ganda aktif; kalau tidak, exit 1.
 */
export async function confirmDestructive(label = "operasi destruktif", target = getTarget()) {
  printTarget(target);
  assertNoProductionDatabase(target);
  assertTestTarget(target);

  if (process.stdin.isTTY && process.stdout.isTTY) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    try {
      const answer = await rl.question(
        `[db-guard] Ketik nama database (${target.database}) untuk konfirmasi ${label}: `
      );
      if (answer.trim() !== target.database) {
        die(`konfirmasi tidak cocok untuk ${label}.`);
      }
    } finally {
      rl.close();
    }
    return target;
  }

  if (!nonTestBypassActive(target)) {
    die(
      `stdin bukan TTY sehingga ${label} tidak bisa dikonfirmasi manual.`,
      `Jalankan di terminal interaktif, atau set ALLOW_NON_TEST_DB=1 DAN ALLOW_NON_TEST_DB_NAME=${target.database}`
    );
  }
  console.warn(
    `[db-guard] stdin bukan TTY; ${label} dilanjutkan karena bypass eksplisit aktif.`
  );
  return target;
}

/**
 * Guard utama untuk script yang menulis/menghapus data.
 * Urutan: parse -> cetak target -> tolak produksi -> wajib _test -> konfirmasi.
 */
export async function guardDatabase({
  destructive = false,
  label = "operasi database",
  forbidProduction = true,
} = {}) {
  const target = getTarget();
  if (destructive) {
    // confirmDestructive mencetak target sekaligus memeriksa produksi,
    // suffix _test, dan konfirmasi manual. Hindari cetak ganda.
    await confirmDestructive(label, target);
    return target;
  }
  printTarget(target);
  if (forbidProduction) assertNoProductionDatabase(target);
  assertTestTarget(target);
  return target;
}

/**
 * Guard untuk script read-only: cukup cetak target. Untuk script yang
 * mencetak PII (mis. dev-query) set forbidProduction=true agar tidak bisa
 * membocorkan data produksi ke terminal.
 */
export function guardReadOnly({ label = "query baca", forbidProduction = false } = {}) {
  const target = getTarget();
  printTarget(target);
  console.log(`[db-guard] ${label}: read-only, tidak menulis data.`);
  if (forbidProduction) assertNoProductionDatabase(target);
  return target;
}
