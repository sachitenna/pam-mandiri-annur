import type { Metadata } from "next";
import { requirePagePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { formatRupiah, formatTanggalWaktu } from "@/lib/money";
import { Badge, Card, Empty, PageHeader, Table, Td, Th } from "@/components/ui";
import { ItemForm, StockForm } from "./forms";

export const metadata: Metadata = { title: "Inventaris" };

export default async function InventoryPage() {
  const user = await requirePagePermission("inventory.read");

  const [items, recent] = await Promise.all([
    prisma.inventoryItem.findMany({ orderBy: [{ category: "asc" }, { name: "asc" }] }),
    prisma.inventoryTransaction.findMany({
      orderBy: { createdAt: "desc" },
      take: 25,
      include: {
        item: { select: { name: true, unit: true } },
        createdBy: { select: { name: true } },
        workOrder: { select: { workNo: true } },
      },
    }),
  ]);

  const canWrite = hasPermission(user.role, "inventory.write");
  const lowStock = items.filter((i) => i.active && i.stock <= i.minStock);
  const totalValue = items.reduce((s, i) => s + i.stock * i.unitCost, 0);

  return (
    <>
      <PageHeader
        title="Inventaris"
        description={`${items.length} jenis barang · nilai persediaan ${formatRupiah(totalValue)}.`}
        action={
          canWrite ? (
            <div className="flex flex-wrap gap-2">
              <StockForm items={items.filter((i) => i.active).map((i) => ({ value: i.id, label: `${i.name} (${i.stock} ${i.unit})` }))} />
              <ItemForm />
            </div>
          ) : null
        }
      />

      {lowStock.length > 0 && (
        <div className="mb-4 rounded-xl border border-warn-600/30 bg-warn-100 px-4 py-3">
          <p className="text-sm font-medium text-warn-600">{lowStock.length} barang mencapai atau di bawah stok minimum</p>
          <p className="mt-1 text-xs text-warn-600">
            {lowStock.map((i) => `${i.name} (${i.stock} ${i.unit})`).join(", ")}
          </p>
        </div>
      )}

      <Card title="Daftar barang" className="mb-4">
        {items.length === 0 ? (
          <Empty title="Belum ada barang" hint="Tambahkan barang inventaris untuk mencatat pemakaian material." />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Kode</Th>
                <Th>Nama</Th>
                <Th>Kategori</Th>
                <Th className="text-right">Stok</Th>
                <Th className="text-right">Min</Th>
                <Th className="text-right">Harga satuan</Th>
                <Th className="text-right">Nilai</Th>
                <Th>Lokasi</Th>
                <Th>Status</Th>
              </tr>
            </thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.id}>
                  <Td className="font-mono text-xs">{i.code}</Td>
                  <Td className="text-sm font-medium">{i.name}</Td>
                  <Td className="text-xs">{i.category}</Td>
                  <Td className={i.stock <= i.minStock ? "text-right text-sm font-semibold text-warn-600" : "text-right text-sm"}>
                    {i.stock} {i.unit}
                  </Td>
                  <Td className="text-right text-xs">{i.minStock}</Td>
                  <Td className="text-right text-sm">{formatRupiah(i.unitCost)}</Td>
                  <Td className="text-right text-sm">{formatRupiah(i.stock * i.unitCost)}</Td>
                  <Td className="text-xs">{i.location ?? "—"}</Td>
                  <Td>
                    <Badge tone={i.active ? (i.stock <= i.minStock ? "warn" : "ok") : "neutral"}>
                      {i.active ? (i.stock <= i.minStock ? "Menipis" : "Tersedia") : "Nonaktif"}
                    </Badge>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      <Card title="Pergerakan stok terakhir">
        {recent.length === 0 ? (
          <Empty title="Belum ada pergerakan stok" />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Waktu</Th>
                <Th>Barang</Th>
                <Th>Jenis</Th>
                <Th className="text-right">Jumlah</Th>
                <Th className="text-right">Sisa</Th>
                <Th>Referensi</Th>
                <Th>Oleh</Th>
              </tr>
            </thead>
            <tbody>
              {recent.map((t) => (
                <tr key={t.id}>
                  <Td className="text-xs">{formatTanggalWaktu(t.createdAt)}</Td>
                  <Td className="text-sm">{t.item.name}</Td>
                  <Td>
                    <Badge tone={t.type === "IN" ? "ok" : t.type === "OUT" ? "warn" : "info"}>
                      {t.type === "IN" ? "Masuk" : t.type === "OUT" ? "Keluar" : "Penyesuaian"}
                    </Badge>
                  </Td>
                  <Td className="text-right text-sm">
                    {t.quantity} {t.item.unit}
                  </Td>
                  <Td className="text-right text-sm">{t.stockAfter}</Td>
                  <Td className="text-xs">{t.workOrder?.workNo ?? t.note ?? "—"}</Td>
                  <Td className="text-xs">{t.createdBy.name}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
