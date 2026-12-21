// Jalankan semua test di scripts/tests/ berurutan, laporkan ringkasannya.
// Tidak butuh database (kecuali test yang memang menyentuh DB, tidak ada di sini).
//
// Pakai: npm test   atau   node scripts/tests/run-all.mjs

import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const files = readdirSync(here)
  .filter((f) => f.endsWith(".test.mjs"))
  .sort();

let failed = 0;
for (const file of files) {
  console.log(`\n=== ${file} ===`);
  const res = spawnSync(process.execPath, ["--import", "tsx", join(here, file)], {
    stdio: "inherit",
    env: process.env,
  });
  if (res.status !== 0) {
    failed += 1;
    console.log(`>>> GAGAL: ${file} (exit ${res.status})`);
  }
}

console.log(`\n=== Ringkasan: ${files.length - failed}/${files.length} file test lulus ===`);
process.exit(failed === 0 ? 0 : 1);
