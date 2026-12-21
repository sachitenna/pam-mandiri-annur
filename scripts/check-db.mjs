import { Client } from "pg";
import { guardReadOnly, requireDatabaseUrl } from "./lib/db-guard.mjs";

// Read-only: hanya membaca daftar tabel. Target DB dicetak tanpa kredensial;
// koneksi memakai DATABASE_URL dari env (tidak ada credential hardcoded).
guardReadOnly({ label: "cek daftar tabel" });

const client = new Client({ connectionString: requireDatabaseUrl() });

try {
  await client.connect();
  const r = await client.query(
    "select table_name from information_schema.tables where table_schema = 'public' order by 1"
  );
  console.log("jumlah tabel:", r.rowCount);
  console.log(r.rows.map((x) => x.table_name).join(", "));
} catch (e) {
  console.error("ERR", e.message);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
