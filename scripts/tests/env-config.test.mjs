// Uji validasi SESSION_SECRET / WHATSAPP_SESSION_KEY di src/lib/env.ts.
//
// Tujuan:
// - placeholder yang dipakai .env.example PASTI ditolak di production
// - secret acak yang valid tetap diterima (tidak over-match)
// - nilai kosong / terlalu pendek ditolak
// - pesan error tidak pernah memuat nilai secret
//
// Tidak menyentuh database. Modul env.ts murni (tanpa import "server-only").

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../..");

const { configProblems } = await import("../../src/lib/env.ts");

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

const VALID_SECRET = "9f2Kq7LmZp0bXr4Tv1Yc6Nh8Jw3Sd5Ga0Ue2If7Ok9Pl4Qa"; // 48 char acak (fixture, bukan secret nyata)
const VALID_WA_KEY = "a3f1c9e7b5d2486013579acefdb0246813579acefdb0246813579acefdb02468"; // hex 64

const base = {
  NODE_ENV: "production",
  DATABASE_URL: "postgresql://u:p@localhost:5432/pam_mandiri_annur?schema=public",
  APP_URL: "https://pam.contoh.id",
  SESSION_SECRET: VALID_SECRET,
  WHATSAPP_SESSION_KEY: VALID_WA_KEY,
};

const problemsOf = (over) => configProblems({ ...base, ...over }, true);
const mentions = (list, needle) => list.some((p) => p.includes(needle));

// 1. Secret acak valid diterima.
check("secret acak 48 char diterima", problemsOf({}).length === 0, JSON.stringify(problemsOf({})));

// 2. Placeholder dari .env.example lama ditolak.
for (const placeholder of [
  "GANTI_DENGAN_STRING_ACAK_MINIMAL_32_KARAKTER",
  "ganti_dengan_apa_saja_yang_penting_panjang",
  "CHANGE_ME_TO_A_LONG_RANDOM_VALUE_NOW",
  "REPLACE_ME_0123456789abcdefghijklmnop",
  "EXAMPLE_SECRET_VALUE_1234567890abcdef",
  "YOUR_SECRET_HERE_1234567890abcdefghij",
  "<isi-secret-acak-disini-minimal-32-karakter>",
]) {
  const list = problemsOf({ SESSION_SECRET: placeholder });
  check(`placeholder ditolak: ${placeholder.slice(0, 18)}...`, mentions(list, "SESSION_SECRET"));
  check(
    `pesan tidak membocorkan nilai: ${placeholder.slice(0, 18)}...`,
    list.every((p) => !p.includes(placeholder))
  );
}

// 3. Nilai kosong / pendek / berulang ditolak.
check("kosong ditolak", mentions(problemsOf({ SESSION_SECRET: "" }), "wajib diisi"));
check("spasi saja ditolak", mentions(problemsOf({ SESSION_SECRET: "   " }), "wajib diisi"));
check("31 karakter ditolak", mentions(problemsOf({ SESSION_SECRET: VALID_SECRET.slice(0, 31) }), "minimal 32"));
check("40 karakter sama semua ditolak", mentions(problemsOf({ SESSION_SECRET: "a".repeat(40) }), "placeholder"));

// 4. Kunci WhatsApp memakai aturan yang sama.
check("WA key placeholder ditolak", mentions(problemsOf({ WHATSAPP_SESSION_KEY: "GANTI_DENGAN_HEX_64_KARAKTER" }), "WHATSAPP_SESSION_KEY"));
check("WA key valid diterima", problemsOf({ WHATSAPP_SESSION_KEY: VALID_WA_KEY }).length === 0);
check("WA key kosong ditolak", mentions(problemsOf({ WHATSAPP_SESSION_KEY: "" }), "WHATSAPP_SESSION_KEY"));

// 5. Nilai contoh di .env.example tidak bisa dipakai langsung di production.
const example = readFileSync(resolve(repo, ".env.example"), "utf8");
const exampleValue = (key) => {
  const match = example.match(new RegExp(`^${key}=(.*)$`, "m"));
  if (!match) return null;
  return match[1].trim().replace(/^"|"$/g, "");
};
const exampleSecret = exampleValue("SESSION_SECRET");
const exampleWaKey = exampleValue("WHATSAPP_SESSION_KEY");
check(".env.example memuat SESSION_SECRET", exampleSecret !== null);
check(".env.example memuat WHATSAPP_SESSION_KEY", exampleWaKey !== null);
if (exampleSecret !== null) {
  check(
    "SESSION_SECRET dari .env.example gagal di production",
    mentions(problemsOf({ SESSION_SECRET: exampleSecret }), "SESSION_SECRET")
  );
}
if (exampleWaKey !== null) {
  check(
    "WHATSAPP_SESSION_KEY dari .env.example gagal di production",
    mentions(problemsOf({ WHATSAPP_SESSION_KEY: exampleWaKey }), "WHATSAPP_SESSION_KEY")
  );
}

// 6. Mode non-production hanya memberi peringatan (tidak melempar).
const devProblems = configProblems({ ...base, NODE_ENV: "development", SESSION_SECRET: "" }, false);
check("mode dev: secret kosong tetap dilaporkan sebagai masalah", mentions(devProblems, "SESSION_SECRET"));

console.log(`\n${passed} lulus, ${failed} gagal`);
process.exit(failed === 0 ? 0 : 1);
