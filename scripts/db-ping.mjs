import { PrismaClient } from "@prisma/client";
import { guardReadOnly } from "./lib/db-guard.mjs";

// Read-only: hanya count + query metadata. Target dicetak tanpa kredensial.
guardReadOnly({ label: "db-ping" });

const p = new PrismaClient();
try {
  console.log("users", await p.user.count());
  console.log("pg", await p.$queryRawUnsafe("select current_database(), count(*)::int as c from information_schema.tables"));
} catch (e) {
  console.log("ERR", e.errorCode, String(e.message).split("\n").slice(-3).join(" "));
} finally {
  await p.$disconnect();
}
