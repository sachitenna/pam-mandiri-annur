import { PrismaClient } from "@prisma/client";
import { guardReadOnly } from "./lib/db-guard.mjs";

// Read-only, tetapi mencetak email/nama pengguna (PII). Karena itu script ini
// sengaja menolak database produksi (pam_mandiri_annur / nama mengandung "prod")
// agar data pelanggan produksi tidak bocor ke terminal pengembang.
guardReadOnly({ label: "dev-query daftar pengguna", forbidProduction: true });

const prisma = new PrismaClient();
const users = await prisma.user.findMany({ select: { email: true, name: true, role: true, status: true } });
console.log(JSON.stringify(users, null, 2));
await prisma.$disconnect();
