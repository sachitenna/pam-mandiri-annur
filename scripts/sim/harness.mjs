/**
 * Pemasang route harness untuk SIMULASI saja.
 *
 * Route harness TIDAK tinggal di src/app/api/ supaya tidak pernah ikut build
 * produksi. File aslinya ada di tools/sim/harness-route.ts. Script ini menyalin
 * (install) atau menghapus (uninstall) salinannya ke src/app/api/test-harness/.
 *
 *   node scripts/sim/harness.mjs install     -> pasang route (hanya bila DB _test)
 *   node scripts/sim/harness.mjs uninstall   -> hapus route
 *   node scripts/sim/harness.mjs status      -> cek apakah terpasang
 *
 * Fail-closed: `install` menolak bila DATABASE_URL bukan database berakhiran _test.
 */

import { existsSync, mkdirSync, copyFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SOURCE = join(ROOT, "tools", "sim", "harness-route.ts");
const TARGET_DIR = join(ROOT, "src", "app", "api", "test-harness");
const TARGET = join(TARGET_DIR, "route.ts");
const MARKER = join(ROOT, "tools", "sim", ".harness-installed");

function dbName() {
  const url = process.env.DATABASE_URL ?? "";
  if (!url) return "";
  return url.split("?")[0].split("/").pop() ?? "";
}

function assertTestDb() {
  const name = dbName();
  if (!name.endsWith("_test")) {
    console.error(`DITOLAK: database "${name || "(tidak ada)"}" bukan database _test.`);
    console.error("Harness hanya boleh dipasang untuk database uji berakhiran _test.");
    process.exit(1);
  }
  return name;
}

const cmd = process.argv[2] ?? "status";

if (cmd === "install") {
  const name = assertTestDb();
  if (!existsSync(SOURCE)) {
    console.error(`DITOLAK: sumber harness tidak ditemukan di ${SOURCE}`);
    process.exit(1);
  }
  mkdirSync(TARGET_DIR, { recursive: true });
  copyFileSync(SOURCE, TARGET);
  writeFileSync(MARKER, `installedAt=${new Date().toISOString()}\ndatabase=${name}\n`, "utf8");
  console.log(`Harness terpasang di src/app/api/test-harness/route.ts (database: ${name}).`);
  console.log("Ingat: hapus lagi dengan `uninstall` sebelum build produksi.");
} else if (cmd === "uninstall") {
  rmSync(TARGET_DIR, { recursive: true, force: true });
  rmSync(MARKER, { force: true });
  console.log("Harness dihapus. src/app/api/test-harness tidak ada lagi.");
} else if (cmd === "status") {
  console.log(`Route terpasang : ${existsSync(TARGET) ? "YA" : "tidak"}`);
  console.log(`Penanda ada     : ${existsSync(MARKER) ? "YA" : "tidak"}`);
  console.log(`Database        : ${dbName() || "(tidak ada DATABASE_URL)"}`);
} else {
  console.error(`Perintah tidak dikenal: ${cmd}. Gunakan install | uninstall | status.`);
  process.exit(1);
}
