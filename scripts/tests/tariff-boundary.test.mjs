// Uji batas blok tarif progresif — memakai kode produksi src/lib/tariff.ts.
//
// Tarif progresif memakai semantik blok INKLUSIF:
//   blockSize = (toM3 ?? MAX) - fromM3 + 1
// Jadi blok 0-10 berisi 11 m3, blok 11-20 berisi 10 m3, blok 21-null tak terbatas.
// Konsekuensinya: 21 m3 pertama sudah terpakai habis oleh blok 0-10 dan 11-20,
// sehingga blok 21+ baru terisi mulai pemakaian 22 m3.
//
// Modul produksi mengimpor "server-only" (menolak dimuat di luar React Server
// Components), jadi skrip ini menjalankan ulang dirinya dengan kondisi
// "react-server" agar "server-only" menjadi modul kosong. tsx menangani
// TypeScript dan alias tsconfig ("@/lib/money").

import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const selfPath = fileURLToPath(import.meta.url);
const hasReactServerCondition =
  process.execArgv.includes("--conditions=react-server") ||
  (process.env.NODE_OPTIONS ?? "").includes("--conditions=react-server");

if (!hasReactServerCondition) {
  const child = spawnSync(
    process.execPath,
    ["--import", "tsx", "--conditions=react-server", selfPath],
    { stdio: "inherit", env: process.env }
  );
  process.exit(child.status ?? 1);
}

const { calculateInvoice } = await import("../../src/lib/tariff.ts");
if (typeof calculateInvoice !== "function") {
  console.error("GAGAL: calculateInvoice tidak diekspor dari src/lib/tariff.ts");
  process.exit(1);
}

/** Paket uji: tiers 0-10 @2000, 11-20 @3000, 21-null @4000, tanpa biaya lain. */
const plan = {
  id: "test-plan",
  name: "Uji Progresif",
  type: "PROGRESSIVE",
  pricePerM3: 9999,
  minimumPolicy: "NONE",
  minimumVolume: 0,
  minimumAmount: 0,
  adminFee: 0,
  maintenanceFee: 0,
  penaltyEnabled: false,
  penaltyPercent: 0,
  penaltyFlat: 0,
  taxPercent: 0,
  tiers: [
    { id: "t1", fromM3: 0, toM3: 10, pricePerM3: 2000, sortOrder: 1 },
    { id: "t2", fromM3: 11, toM3: 20, pricePerM3: 3000, sortOrder: 2 },
    { id: "t3", fromM3: 21, toM3: null, pricePerM3: 4000, sortOrder: 3 },
  ],
};

// Ekspektasi dihitung manual dari blockSize = to - from + 1:
//   blok1 = 0..10  (11 m3) @2000; blok2 = 11..20 (10 m3) @3000; blok3 = 21+ (tak terbatas) @4000.
// volume 0  : 0
// volume 1  : 1*2000 = 2000                                  (blok1 1)
// volume 10 : 10*2000 = 20000                                (blok1 10)
// volume 11 : 11*2000 = 22000                                (blok1 11)
// volume 20 : 11*2000 + 9*3000 = 22000 + 27000 = 49000       (blok2 9)
// volume 21 : 11*2000 + 10*3000 = 22000 + 30000 = 52000      (blok3 0; 21 unit habis di blok1+2)
// volume 22 : 22000 + 30000 + 1*4000 = 56000                 (blok3 1; blok 21+ mulai terisi di 22)
// volume 25 : 22000 + 30000 + 4*4000 = 68000                 (blok3 4)
// volume 30 : 22000 + 30000 + 9*4000 = 88000                 (blok3 9)
// volume 31 : 22000 + 30000 + 10*4000 = 92000                (blok3 10)
const cases = [
  { volume: 0, expectedBlocks: [], expected: 0 },
  { volume: 1, expectedBlocks: [1], expected: 2000 },
  { volume: 10, expectedBlocks: [10], expected: 20000 },
  { volume: 11, expectedBlocks: [11], expected: 22000 },
  { volume: 20, expectedBlocks: [11, 9], expected: 49000 },
  { volume: 21, expectedBlocks: [11, 10], expected: 52000 },
  { volume: 22, expectedBlocks: [11, 10, 1], expected: 56000 },
  { volume: 25, expectedBlocks: [11, 10, 4], expected: 68000 },
  { volume: 30, expectedBlocks: [11, 10, 9], expected: 88000 },
  { volume: 31, expectedBlocks: [11, 10, 10], expected: 92000 },
];

let failures = 0;

for (const c of cases) {
  const res = calculateInvoice({ plan, usage: c.volume, additionalFee: 0, discount: 0 });
  const waterLines = res.lines.filter((l) => l.kind === "WATER");
  const gotBlocks = waterLines.map((l) => l.meta?.used ?? 0);
  const gotTotal = res.total;

  const blocksOk = JSON.stringify(gotBlocks) === JSON.stringify(c.expectedBlocks);
  const totalOk = gotTotal === c.expected;
  const ok = blocksOk && totalOk;

  const labels = waterLines.map((l) => l.label).join(" | ") || "(tidak ada blok)";
  console.log(
    `${ok ? "PASS" : "FAIL"} volume=${c.volume} m3 -> total=${gotTotal} (harap ${c.expected}), ` +
      `blok=[${gotBlocks.join(",")}] (harap [${c.expectedBlocks.join(",")}]) :: ${labels}`
  );

  if (!ok) failures += 1;
}

console.log(
  `\nRingkasan: ${cases.length - failures}/${cases.length} lulus, ${failures} gagal. ` +
    `Semantik blok inklusif: blockSize = toM3 - fromM3 + 1.`
);

process.exit(failures > 0 ? 1 : 0);
