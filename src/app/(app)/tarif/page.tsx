import type { Metadata } from "next";
import { requirePagePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { formatRupiah } from "@/lib/money";
import { Badge, Card, Empty, PageHeader, Table, Td, Th } from "@/components/ui";
import { CreateTariffForm, RetirePlanForm, TogglePlanForm } from "./forms";

export const metadata: Metadata = { title: "Tarif Air" };

const POLICY_LABEL = { NONE: "Tanpa minimum", VOLUME: "Minimum volume", AMOUNT: "Minimum nominal" } as const;

export default async function TariffPage() {
  const user = await requirePagePermission("tariff.read");
  const canWrite = hasPermission(user.role, "tariff.write");

  const [plans, categories] = await Promise.all([
    prisma.tariffPlan.findMany({
      orderBy: [{ active: "desc" }, { createdAt: "desc" }],
      include: {
        category: { select: { name: true } },
        tiers: { orderBy: { sortOrder: "asc" } },
        _count: { select: { customers: true, invoices: true } },
      },
    }),
    prisma.customerCategory.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
  ]);

  return (
    <>
      <PageHeader
        title="Tarif Air"
        description="Semua nominal berasal dari konfigurasi di halaman ini. Tidak ada harga yang ditanam di kode."
        action={
          canWrite ? (
            <CreateTariffForm categories={categories.map((c) => ({ value: c.id, label: c.name }))} />
          ) : null
        }
      />

      {plans.length === 0 ? (
        <Card>
          <Empty
            title="Belum ada paket tarif"
            hint="Tagihan tidak dapat diterbitkan sebelum ada paket tarif aktif. Buat paket pertama lewat tombol di atas."
          />
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {plans.map((plan) => (
            <Card
              key={plan.id}
              title={
                <span className="flex items-center gap-2">
                  {plan.name}
                  {plan.active ? <Badge tone="ok">Aktif</Badge> : <Badge tone="neutral">Nonaktif</Badge>}
                </span>
              }
              description={`${plan.type === "FLAT" ? "Flat" : "Progresif"} · ${plan.category?.name ?? "semua kategori"} · ${plan._count.customers} pelanggan`}
              action={
                canWrite ? (
                  <div className="flex items-center gap-3">
                    <TogglePlanForm id={plan.id} active={plan.active} />
                    {plan.active && <RetirePlanForm id={plan.id} />}
                  </div>
                ) : null
              }
            >
              <dl className="grid grid-cols-1 gap-x-4 gap-y-2 text-sm min-[420px]:grid-cols-2">
                {plan.type === "FLAT" ? (
                  <div className="col-span-2">
                    <dt className="text-[var(--muted)]">Harga per m3</dt>
                    <dd className="font-semibold">{formatRupiah(plan.pricePerM3)}</dd>
                  </div>
                ) : (
                  <div className="col-span-2">
                    <dt className="mb-1 text-[var(--muted)]">Blok progresif</dt>
                    <dd>
                      {plan.tiers.length === 0 ? (
                        <span className="text-xs text-bad-600">Belum ada blok — tagihan progresif tidak bisa dihitung.</span>
                      ) : (
                        <ul className="space-y-1">
                          {plan.tiers.map((t) => (
                            <li key={t.id} className="flex justify-between gap-3 text-xs">
                              <span>
                                {t.fromM3}–{t.toM3 ?? "∞"} m3
                              </span>
                              <span className="font-medium">{formatRupiah(t.pricePerM3)}/m3</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </dd>
                  </div>
                )}
                <div>
                  <dt className="text-[var(--muted)]">Administrasi</dt>
                  <dd>{formatRupiah(plan.adminFee)}</dd>
                </div>
                <div>
                  <dt className="text-[var(--muted)]">Pemeliharaan</dt>
                  <dd>{formatRupiah(plan.maintenanceFee)}</dd>
                </div>
                <div>
                  <dt className="text-[var(--muted)]">Kebijakan minimum</dt>
                  <dd className="text-xs">
                    {POLICY_LABEL[plan.minimumPolicy]}
                    {plan.minimumPolicy === "VOLUME" && ` · ${plan.minimumVolume} m3`}
                    {plan.minimumPolicy === "AMOUNT" && ` · ${formatRupiah(plan.minimumAmount)}`}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--muted)]">Pajak</dt>
                  <dd>{plan.taxPercent}%</dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-[var(--muted)]">Denda</dt>
                  <dd className="text-xs">
                    {plan.penaltyEnabled
                      ? `${plan.penaltyPercent}% + ${formatRupiah(plan.penaltyFlat)}`
                      : "Tidak aktif"}
                  </dd>
                </div>
              </dl>
            </Card>
          ))}
        </div>
      )}

      <Card className="mt-4" title="Catatan penerapan">
        <Table>
          <thead>
            <tr>
              <Th>Perilaku</Th>
              <Th>Penjelasan</Th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <Td className="text-sm font-medium">Snapshot tarif</Td>
              <Td className="text-sm text-[var(--muted)]">
                Setiap tagihan menyimpan salinan tarif yang dipakai saat terbit, sehingga perubahan tarif
                tidak mengubah tagihan lama.
              </Td>
            </tr>
            <tr>
              <Td className="text-sm font-medium">Nonaktif vs hentikan</Td>
              <Td className="text-sm text-[var(--muted)]">
                Nonaktif menyembunyikan paket dari pilihan baru. Hentikan menutup masa berlaku, dan hanya
                bisa dilakukan bila tidak ada pelanggan aktif yang masih memakainya.
              </Td>
            </tr>
          </tbody>
        </Table>
      </Card>
    </>
  );
}
