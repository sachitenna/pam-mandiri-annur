// Pindai rahasia di file yang di-track git. Hanya melaporkan nama file + jenis,
// tidak pernah mencetak nilainya.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const files = execFileSync("git", ["ls-files"], { encoding: "utf8" })
  .split(/\r?\n/)
  .filter(Boolean)
  .filter((f) => !/\.(png|jpg|jpeg|gif|webp|ico|woff2?|ttf|zip|pdf)$/i.test(f));

const rules = [
  ["placeholder", /GANTI_|CHANGE_ME|REPLACE_ME|isi_di_sini|<GANTI/i],
  ["secret-assignment", /(SESSION_SECRET|WHATSAPP_SESSION_KEY|API_KEY|WEBHOOK_SECRET)\s*[:=]\s*["']?[A-Za-z0-9+/=_-]{16,}/],
  ["db-url-with-password", /postgres(ql)?:\/\/[^\s"'`]+:[^\s"'`@]{6,}@/],
  ["private-key", /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/],
  ["wa-credential", /"creds"\s*:\s*\{|noiseKey|signedIdentityKey|advSecretKey/],
];

const hits = new Map();
for (const f of files) {
  let text;
  try {
    text = readFileSync(f, "utf8");
  } catch {
    continue;
  }
  if (text.length > 2_000_000) continue;
  for (const [kind, re] of rules) {
    if (re.test(text)) {
      if (!hits.has(f)) hits.set(f, new Set());
      hits.get(f).add(kind);
    }
  }
}

if (hits.size === 0) {
  console.log("BERSIH: tidak ada pola rahasia di file yang di-track.");
} else {
  for (const [f, kinds] of [...hits].sort()) console.log(`${f} :: ${[...kinds].join(", ")}`);
}
