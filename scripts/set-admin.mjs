/**
 * Provisioning akun SUPER_ADMIN dari shell server.
 *
 * Ini satu-satunya jalur resmi membuat administrator di production. Halaman
 * /setup publik dimatikan saat NODE_ENV=production.
 *
 * Pakai:
 *   node scripts/set-admin.mjs --email admin@contoh.id --name "Nama Admin"
 *     -> password diminta lewat prompt tersembunyi (tidak masuk shell history)
 *
 *   printf '%s' "$ADMIN_PASSWORD" | node scripts/set-admin.mjs --email ... --password-stdin
 *     -> password dari pipe (aman untuk deployment otomatis)
 *
 *   node scripts/set-admin.mjs --email ... --reset-password
 *     -> ganti password akun yang sudah ada, tanpa membuat akun baru
 *
 * Flag lain:
 *   --db <nama>   wajib bila target BUKAN database _test. Harus sama persis
 *                 dengan nama database di DATABASE_URL (mencegah salah target).
 *   --yes         lewati konfirmasi interaktif (untuk skrip deployment)
 *
 * Password TIDAK PERNAH di-echo, tidak pernah ditulis ke log, dan tidak
 * diterima lewat argumen CLI biasa (agar tidak terlihat di `ps`/history).
 */
import { PrismaClient } from "@prisma/client";
import { hash } from "@node-rs/argon2";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return undefined;
  const next = process.argv[i + 1];
  return next && !next.startsWith("--") ? next : "";
}

const hasFlag = (name) => process.argv.includes(`--${name}`);

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

// --- target database --------------------------------------------------------

const dbUrl = process.env.DATABASE_URL ?? "";
if (!dbUrl) fail("DATABASE_URL belum diset. Ekspor dulu (mis. `set -a; . ./.env; set +a`).");

let parsed;
try {
  parsed = new URL(dbUrl);
} catch {
  fail("DATABASE_URL tidak bisa di-parse sebagai URL.");
}
const targetDb = parsed.pathname.replace(/^\//, "");
const targetHost = parsed.hostname;
const targetPort = parsed.port || "5432";
const isTestDb = targetDb.endsWith("_test");

console.log("Target database:");
console.log(`  host : ${targetHost}:${targetPort}`);
console.log(`  nama : ${targetDb}`);
console.log(`  jenis: ${isTestDb ? "UJI (_test)" : "BUKAN database uji"}`);

if (!isTestDb) {
  const declared = arg("db");
  if (declared !== targetDb) {
    fail(
      `DITOLAK: target bukan database _test tetapi --db tidak cocok.\n` +
        `Tambahkan --db ${targetDb} bila memang ini database yang dimaksud.`
    );
  }
}

// --- password ---------------------------------------------------------------

const email = (arg("email") ?? process.env.ADMIN_EMAIL ?? "").trim().toLowerCase();
const name = (arg("name") ?? process.env.ADMIN_NAME ?? "").trim();
const resetOnly = hasFlag("reset-password");

if (!email || !email.includes("@")) fail("Email admin wajib diisi (--email atau ADMIN_EMAIL).");

if (arg("password") !== undefined || hasFlag("password")) {
  fail(
    "DITOLAK: jangan menulis password sebagai argumen CLI (terlihat di riwayat shell dan daftar proses).\n" +
      "Gunakan prompt tersembunyi, atau: --password-stdin dengan pipe."
  );
}

async function readPassword() {
  if (hasFlag("password-stdin")) {
    const chunks = [];
    for await (const chunk of stdin) chunks.push(chunk);
    return Buffer.concat(chunks).toString("utf8").replace(/\r?\n$/, "");
  }
  const fromEnv = process.env.ADMIN_PASSWORD ?? "";
  if (fromEnv) return fromEnv;
  if (!stdin.isTTY) {
    fail("Tidak ada TTY untuk prompt. Pakai --password-stdin (pipe) atau env ADMIN_PASSWORD sementara.");
  }
  const rl = createInterface({ input: stdin, output: stdout, terminal: true });
  // Sembunyikan echo selama mengetik password.
  const original = rl._writeToOutput?.bind(rl);
  rl._writeToOutput = (str) => {
    if (str.includes("Password")) original?.(str);
  };
  try {
    const value = await rl.question("Password Super Admin: ");
    stdout.write("\n");
    return value;
  } finally {
    rl.close();
  }
}

function validatePassword(password) {
  if (password.length < 10) return "minimal 10 karakter";
  if (!/[a-z]/.test(password)) return "harus memuat huruf kecil";
  if (!/[A-Z]/.test(password)) return "harus memuat huruf besar";
  if (!/[0-9]/.test(password)) return "harus memuat angka";
  return null;
}

const prisma = new PrismaClient();

const existing = await prisma.user.findUnique({ where: { email } });

if (resetOnly && !existing) {
  await prisma.$disconnect();
  fail(`Akun ${email} tidak ditemukan. Tanpa --reset-password, script ini akan membuat akun baru.`);
}

// Konfirmasi eksplisit untuk database non-uji, sebelum menulis apa pun.
if (!isTestDb && !hasFlag("yes")) {
  if (!stdin.isTTY) {
    await prisma.$disconnect();
    fail("Target bukan database uji dan tidak ada TTY untuk konfirmasi. Tambahkan --yes bila yakin.");
  }
  const rl = createInterface({ input: stdin, output: stdout });
  const answer = await rl.question(`Ketik nama database "${targetDb}" untuk melanjutkan: `);
  rl.close();
  if (answer.trim() !== targetDb) {
    await prisma.$disconnect();
    fail("Konfirmasi tidak cocok. Dibatalkan, tidak ada perubahan.");
  }
}

const password = await readPassword();
const problem = validatePassword(password);
if (problem) {
  await prisma.$disconnect();
  fail(`Password ditolak: ${problem}.`);
}

const passwordHash = await hash(password, {
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
  algorithm: 2, // Argon2id
});

const user = existing
  ? await prisma.user.update({
      where: { email },
      data: { name: name || existing.name, passwordHash, role: "SUPER_ADMIN", status: "ACTIVE" },
    })
  : await prisma.user.create({
      data: {
        email,
        name: name || "Super Admin",
        passwordHash,
        role: "SUPER_ADMIN",
        status: "ACTIVE",
      },
    });

const removed = await prisma.session.deleteMany({ where: { userId: user.id } });
await prisma.$disconnect();

// Tidak pernah mencetak password/hash.
console.log(
  `${existing ? "Password diperbarui" : "Dibuat"}: ${user.email} (${user.role}, ${user.status}) di ${targetDb}; sesi lama dihapus: ${removed.count}`
);
