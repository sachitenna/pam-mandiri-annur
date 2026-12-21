import EmbeddedPostgres from "embedded-postgres";
import path from "node:path";
import fs from "node:fs";

// Catatan: ini cluster PostgreSQL LOKAL (embedded), bukan database demo/seed.
// Guard _test tidak dipakai karena tujuannya memang membuat database dev lokal
// (default pam_mandiri_annur) di dalam folder .pgdata yang sudah di-.gitignore.
// Meski begitu, TIDAK ada password hardcoded: password wajib dari env
// PG_PASSWORD, atau diambil dari DATABASE_URL bila ada. Target selalu dicetak
// tanpa password.

const root = path.resolve(import.meta.dirname, "..");
const dataDir = path.join(root, ".pgdata");
const port = Number(process.env.PG_PORT ?? 55432);
const dbName = process.env.PG_DATABASE ?? "pam_mandiri_annur";
const user = process.env.PG_USER ?? "postgres";

function resolvePassword() {
  if (process.env.PG_PASSWORD) return process.env.PG_PASSWORD;
  const url = process.env.DATABASE_URL;
  if (url) {
    try {
      const parsed = new URL(url);
      if (parsed.password) return decodeURIComponent(parsed.password);
    } catch {
      // jatuh ke error di bawah
    }
  }
  console.error(
    "[pg] PG_PASSWORD wajib diset (atau sediakan DATABASE_URL yang memuat password). Tidak ada password default di kode."
  );
  process.exit(1);
}

const password = resolvePassword();
console.log(`[pg] target lokal -> localhost:${port}/${dbName}`);

const pg = new EmbeddedPostgres({
  databaseDir: dataDir,
  user,
  password,
  port,
  persistent: true,
});

const cmd = process.argv[2] ?? "start";

if (cmd === "init") {
  if (fs.existsSync(path.join(dataDir, "PG_VERSION"))) {
    console.log("data dir sudah terinisialisasi, lewati.");
  } else {
    await pg.initialise();
    console.log("cluster diinisialisasi di", dataDir);
  }
  await pg.start();
  try {
    await pg.createDatabase(dbName);
    console.log("database dibuat:", dbName);
  } catch (e) {
    console.log("database sudah ada / dilewati:", e.message?.slice(0, 120));
  }
  await pg.stop();
  console.log("OK");
} else if (cmd === "start") {
  await pg.start();
  console.log(`postgres jalan di port ${port}`);
} else if (cmd === "stop") {
  await pg.stop();
  console.log("postgres berhenti");
}
