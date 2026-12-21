// Uji penentuan client IP (trusted proxy) di src/lib/rate-limit.ts.
//
// Membuktikan logika header proxy: X-Forwarded-For / X-Real-IP hanya dipakai
// bila TRUST_PROXY=1. Tanpa itu, header palsu dari klien tidak berpengaruh
// (sehingga tidak bisa dipakai untuk bypass rate limit per-IP).
//
// Catatan: ini uji unit. Perilaku nyata di belakang Nginx (header ditimpa proxy)
// tetap NOT TESTED sampai ada server staging.

import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const selfPath = fileURLToPath(import.meta.url);
const hasReactServerCondition =
  process.execArgv.includes("--conditions=react-server") ||
  (process.env.NODE_OPTIONS ?? "").includes("--conditions=react-server");

if (!hasReactServerCondition) {
  const child = spawnSync(process.execPath, ["--import", "tsx", "--conditions=react-server", selfPath], {
    stdio: "inherit",
    env: process.env,
  });
  process.exit(child.status ?? 1);
}

const { clientIp } = await import("../../src/lib/rate-limit.ts");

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

const h = (init) => new Headers(init);
const spoof = { "x-forwarded-for": "1.2.3.4", "x-real-ip": "5.6.7.8" };

check("TRUST_PROXY tidak diset -> null", clientIp(h(spoof), {}) === null);
check("TRUST_PROXY=0 -> null", clientIp(h(spoof), { TRUST_PROXY: "0" }) === null);
check("TRUST_PROXY=1 -> ambil IP pertama XFF", clientIp(h(spoof), { TRUST_PROXY: "1" }) === "1.2.3.4");
check(
  "TRUST_PROXY=1 dengan rantai proxy -> IP klien pertama",
  clientIp(h({ "x-forwarded-for": "203.0.113.9, 10.0.0.5" }), { TRUST_PROXY: "1" }) === "203.0.113.9"
);
check(
  "TRUST_PROXY=1 tanpa XFF -> pakai X-Real-IP",
  clientIp(h({ "x-real-ip": "198.51.100.7" }), { TRUST_PROXY: "1" }) === "198.51.100.7"
);
check("tanpa header apa pun -> null", clientIp(h({}), { TRUST_PROXY: "1" }) === null);
check(
  "nilai sangat panjang dipotong 64 karakter",
  (clientIp(h({ "x-forwarded-for": "9".repeat(200) }), { TRUST_PROXY: "1" }) ?? "").length === 64
);

console.log(`\n${passed} lulus, ${failed} gagal`);
process.exit(failed === 0 ? 0 : 1);
