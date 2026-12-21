/**
 * Pemeriksaan route manifest hasil build produksi.
 *
 * Gagal (exit 1) bila:
 *   - route /api/test-harness masih terdaftar di manifest build, atau
 *   - folder src/app/api/test-harness masih ada di source tree.
 *
 * Jalankan setelah `npm run build`:
 *   node scripts/verify-build.mjs
 */

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const MANIFESTS = [
  ".next/app-path-routes-manifest.json",
  ".next/routes-manifest.json",
  ".next/prerender-manifest.json",
];

let failed = false;

function fail(msg) {
  failed = true;
  console.error(`GAGAL: ${msg}`);
}

for (const file of MANIFESTS) {
  if (!existsSync(file)) {
    console.log(`- ${file}: tidak ada (lewati)`);
    continue;
  }
  const raw = readFileSync(file, "utf8");
  if (raw.includes("test-harness")) {
    fail(`${file} masih memuat "test-harness".`);
  } else {
    console.log(`- ${file}: bersih`);
  }
}

if (existsSync("src/app/api/test-harness")) {
  fail("folder src/app/api/test-harness masih ada di source tree.");
} else {
  console.log("- src/app/api/test-harness: tidak ada");
}

// Daftar seluruh route API yang ter-build, untuk catatan audit.
const apiDir = ".next/server/app/api";
if (existsSync(apiDir)) {
  const found = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) walk(full);
      else if (entry.endsWith(".js") || entry.endsWith(".body")) found.push(full);
    }
  };
  walk(apiDir);
  const routes = [...new Set(found.map((f) => f.replace(/\\/g, "/").replace(/^\.next\/server\/app/, "").replace(/\/(route\.js|route\.body)$/, "")))];
  console.log(`Route API ter-build: ${routes.length ? routes.join(", ") : "(tidak ada)"}`);
}

if (failed) process.exit(1);
console.log("OK: route test harness tidak ada di build produksi.");
