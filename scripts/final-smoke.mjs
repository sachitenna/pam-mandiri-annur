import { guardDatabase } from "./lib/db-guard.mjs";

// Smoke test memicu login (bisa menulis audit/sesi) ke aplikasi yang memakai
// DATABASE_URL. Fail-closed: hanya database _test, tidak pernah produksi.
await guardDatabase({ destructive: false, label: "final smoke test" });

const A = process.env.APP_URL ?? "http://127.0.0.1:3000";
const d = (s) => s.replace(/&quot;/g, '"').replace(/&amp;/g, "&");
async function login(e, p) {
  const h = await (await fetch(`${A}/login`)).text();
  const fd = new FormData();
  for (const m of h.matchAll(/<input type="hidden" name="([^"]+)"(?: value="([^"]*)")?/g)) fd.append(m[1], d(m[2] ?? ""));
  fd.append("email", e);
  fd.append("password", p);
  const r = await fetch(`${A}/login`, { method: "POST", body: fd, redirect: "manual" });
  return (r.headers.getSetCookie?.() ?? []).find((c) => c.startsWith("pam_session="))?.split(";")[0];
}
const adminEmail = process.env.DEMO_ADMIN_EMAIL ?? "admin@annur.local";
const adminPassword = process.env.DEMO_ADMIN_PASSWORD ?? "";
const cashierEmail = process.env.DEMO_CASHIER_EMAIL ?? "kasir@annur.local";
const cashierPassword = process.env.DEMO_CASHIER_PASSWORD ?? adminPassword;
if (!adminPassword) {
  console.error("[final-smoke] DEMO_ADMIN_PASSWORD wajib diisi (tidak ada password di kode).");
  process.exit(1);
}
const ad = await login(adminEmail, adminPassword);
const ka = cashierPassword ? await login(cashierEmail, cashierPassword) : null;
const pages = [
  ["admin", ad, "/dashboard"], ["admin", ad, "/pelanggan"], ["admin", ad, "/pekerja"],
  ["admin", ad, "/pencatatan-meter"], ["admin", ad, "/tarif"], ["admin", ad, "/tagihan"],
  ["admin", ad, "/pembayaran"], ["admin", ad, "/kas"], ["admin", ad, "/pengaduan"],
  ["admin", ad, "/pekerjaan-teknis"], ["admin", ad, "/inventaris"], ["admin", ad, "/laporan"],
  ["admin", ad, "/notifikasi"], ["admin", ad, "/pengaturan"], ["admin", ad, "/audit-log"],
  ["admin", ad, "/pengaturan/whatsapp"], ["admin", ad, "/pengaturan/whatsapp/template"],
  ["admin", ad, "/whatsapp/riwayat"], ["admin", ad, "/api/whatsapp/status"],
  ["admin", ad, "/akses-ditolak"], ["kasir", ka, "/tagihan"], ["kasir", ka, "/pengaturan"],
];
let bad = 0;
for (const [who, c, p] of pages) {
  if (!c) {
    console.log(`SKIP ${who} ${p} -> akun demo tidak ada`);
    continue;
  }
  const r = await fetch(`${A}${p}`, { headers: { cookie: c }, redirect: "manual" });
  const b = r.status === 200 ? await r.text() : "";
  const redir = /NEXT_REDIRECT;(?:replace|push);([^;"]+)/.exec(b)?.[1] ?? null;
  const crash = /"digest":"(?!NEXT_)/.test(b);
  const ok = r.status === 200 && !crash;
  if (!ok) bad++;
  console.log(`${ok ? "OK " : "BAD"} ${who} ${p} -> ${r.status}${redir ? ` redirect ${redir}` : ""}${crash ? " CRASH" : ""}`);
}
console.log(bad === 0 ? "\nSMOKE LULUS" : `\n${bad} halaman bermasalah`);
