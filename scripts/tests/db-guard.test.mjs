// Uji guard database (scripts/lib/db-guard.mjs + prisma/seed.mjs).
//
// Yang dibuktikan:
// - database *_test diizinkan
// - database produksi ditolak (tanpa jalur bypass)
// - database tanpa suffix _test ditolak
// - URL malformed / kosong / protokol salah ditolak
// - seed.mjs benar-benar keluar sebelum koneksi saat target bukan _test
// - pesan/output guard tidak memuat password

import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../..");

const { classifyTarget, parseDatabaseUrl } = await import("../lib/db-guard.mjs");

let passed = 0;
let failed = 0;
function check(name, ok, detail) {
  if (ok) {
    passed += 1;
    console.log(`PASS ${name}`);
  } else {
    failed += 1;
    console.log(`FAIL ${name}${detail ? ` -> ${detail}` : ""}`);
  }
}

const FAKE_PW = "SandiRahasiaUji123";
const testUrl = `postgresql://pam_app:${FAKE_PW}@localhost:55432/pam_mandiri_annur_test?schema=public`;

// 1. *_test diizinkan dan target tidak memuat password.
const okTest = classifyTarget(testUrl, {});
check("database _test diizinkan", okTest.ok === true && okTest.target.isTest === true, JSON.stringify(okTest));
check("nama database terbaca benar", okTest.target?.database === "pam_mandiri_annur_test");
check("target tidak memuat password", !JSON.stringify(okTest.target).includes(FAKE_PW));

// 2. Production ditolak, termasuk walau bypass ganda disetel.
const prodUrl = `postgresql://pam_app:${FAKE_PW}@localhost:55432/pam_mandiri_annur?schema=public`;
const prod = classifyTarget(prodUrl, {});
check("database produksi ditolak", prod.ok === false, JSON.stringify(prod));
check("pesan penolakan menyebut produksi", String(prod.error).toLowerCase().includes("produksi"));
const prodBypass = classifyTarget(prodUrl, {
  ALLOW_NON_TEST_DB: "1",
  ALLOW_NON_TEST_DB_NAME: "pam_mandiri_annur",
});
check("produksi tetap ditolak walau bypass disetel", prodBypass.ok === false);

// 3. Tanpa suffix _test ditolak.
const staging = classifyTarget("postgresql://u:p@localhost:5432/pam_mandiri_annur_staging", {});
check("database tanpa suffix _test ditolak", staging.ok === false, JSON.stringify(staging));

// 4. URL malformed / kosong / protokol salah / tanpa nama DB ditolak.
for (const [label, raw] of [
  ["URL malformed", "bukan-url-database"],
  ["URL kosong", ""],
  ["URL spasi", "   "],
  ["env undefined", undefined],
  ["protokol salah", "mysql://u:p@localhost:3306/pam_mandiri_annur_test"],
  ["tanpa nama database", "postgresql://u:p@localhost:5432/"],
]) {
  const r = parseDatabaseUrl(raw);
  check(`${label} ditolak`, r.ok === false, JSON.stringify(r));
}

// 5. Bypass ganda eksplisit hanya untuk nama yang persis sama.
const stagingName = "pam_mandiri_annur_staging";
check(
  "bypass ganda dengan nama tepat diizinkan",
  classifyTarget(`postgresql://u:p@localhost:5432/${stagingName}`, {
    ALLOW_NON_TEST_DB: "1",
    ALLOW_NON_TEST_DB_NAME: stagingName,
  }).ok === true
);
check(
  "bypass ganda dengan nama salah ketik tetap ditolak",
  classifyTarget(`postgresql://u:p@localhost:5432/${stagingName}`, {
    ALLOW_NON_TEST_DB: "1",
    ALLOW_NON_TEST_DB_NAME: "pam_mandiri_annur_stagin",
  }).ok === false
);

// 6. Seed nyata: keluar non-zero sebelum koneksi bila target produksi / non-test.
//    Port 1 memastikan kalau guard bocor, Prisma akan gagal koneksi dengan pesan lain.
for (const [label, url] of [
  ["produksi", `postgresql://pam_app:${FAKE_PW}@127.0.0.1:1/pam_mandiri_annur`],
  ["staging tanpa suffix", `postgresql://pam_app:${FAKE_PW}@127.0.0.1:1/pam_mandiri_annur_staging`],
  ["kosong", ""],
]) {
  const child = spawnSync(process.execPath, [resolve(repo, "prisma/seed.mjs")], {
    cwd: repo,
    env: { ...process.env, DATABASE_URL: url },
    encoding: "utf8",
    timeout: 30000,
  });
  const out = `${child.stdout ?? ""}${child.stderr ?? ""}`;
  check(`seed ditolak untuk target ${label}`, child.status !== 0, `status=${child.status}`);
  check(`seed ${label}: pesan guard muncul`, /DITOLAK/.test(out), out.slice(0, 200));
  check(`seed ${label}: output tidak memuat password`, !out.includes(FAKE_PW));
}

console.log(`\n${passed} lulus, ${failed} gagal`);
process.exit(failed === 0 ? 0 : 1);
