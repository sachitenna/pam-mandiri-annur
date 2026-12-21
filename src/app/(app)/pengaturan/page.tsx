import type { Metadata } from "next";
import { requirePagePermission } from "@/lib/auth";
import { hasPermission, STAFF_ROLES } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { formatRupiah } from "@/lib/money";
import { getSettings, checkBillingReady } from "@/lib/settings";
import { Badge, Card, Notice, PageHeader, Table, Td, Th } from "@/components/ui";
import { AreaForm, CategoryForm, OrgSettingsForm, PaymentMethodForm, ToggleUserForm, UserForm } from "./forms";

export const metadata: Metadata = { title: "Pengaturan" };

export default async function SettingsPage() {
  const user = await requirePagePermission("settings.read");
  const canWriteSettings = hasPermission(user.role, "settings.write");
  const canManageUsers = hasPermission(user.role, "user.manage");

  const [settings, methods, cashAccounts, areas, categories, users, tariffs, customers] = await Promise.all([
    getSettings(),
    prisma.paymentMethod.findMany({ orderBy: { name: "asc" } }),
    prisma.cashAccount.findMany({ orderBy: { name: "asc" } }),
    prisma.serviceArea.findMany({ orderBy: { name: "asc" } }),
    prisma.customerCategory.findMany({ orderBy: { name: "asc" } }),
    prisma.user.findMany({
      // Akun non-staf (sisa role CUSTOMER) bukan pengguna aplikasi; jangan ditampilkan.
      where: { role: { in: [...STAFF_ROLES] } },
      orderBy: [{ role: "asc" }, { name: "asc" }],
      select: { id: true, name: true, email: true, role: true, status: true, lastLoginAt: true },
    }),
    prisma.tariffPlan.findMany({
      where: { active: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true, pricePerM3: true, category: { select: { name: true } } },
    }),
    prisma.customer.count({ where: { status: "ACTIVE" } }),
  ]);

  const readiness = checkBillingReady(settings, { tariffs: tariffs.length, customers });

  return (
    <>
      <PageHeader title="Pengaturan" description="Identitas organisasi, data referensi, dan akun pengguna." />

      {!readiness.ready && (
        <div className="mb-4">
          <Notice tone="warn">
            <p className="font-medium">Tagihan belum bisa diterbitkan:</p>
            <ul className="mt-1 list-disc pl-5 text-xs">
              {readiness.problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </Notice>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Identitas organisasi" className="lg:col-span-2">
          {canWriteSettings ? (
            <OrgSettingsForm settings={settings} />
          ) : (
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-[var(--muted)]">Nama</dt>
                <dd>{settings.orgName ?? "—"}</dd>
              </div>
              <div>
                <dt className="text-[var(--muted)]">Telepon</dt>
                <dd>{settings.orgPhone ?? "—"}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-[var(--muted)]">Alamat</dt>
                <dd>{settings.orgAddress ?? "—"}</dd>
              </div>
              <div>
                <dt className="text-[var(--muted)]">Jatuh tempo</dt>
                <dd>tanggal {settings.dueDay ?? "—"}</dd>
              </div>
            </dl>
          )}
        </Card>

        <Card title="Metode pembayaran">
          {methods.length === 0 ? (
            <p className="mb-3 text-xs text-[var(--muted)]">Belum ada metode. Pembayaran belum bisa dicatat.</p>
          ) : (
            <ul className="mb-3 flex flex-wrap gap-1.5">
              {methods.map((m) => (
                <li key={m.id} className="rounded-full border border-[var(--border-strong)] bg-white px-2.5 py-1 text-xs font-medium text-ink-700">
                  {m.name}
                  {!m.active && " (nonaktif)"}
                </li>
              ))}
            </ul>
          )}
          {hasPermission(user.role, "settings.write") && <PaymentMethodForm />}
        </Card>

        <Card title="Akun kas">
          {cashAccounts.length === 0 ? (
            <p className="text-xs text-[var(--muted)]">Belum ada akun kas. Tambahkan di halaman Kas.</p>
          ) : (
            <ul className="flex flex-wrap gap-1.5">
              {cashAccounts.map((c) => (
                <li key={c.id} className="rounded-full border border-[var(--border-strong)] bg-white px-2.5 py-1 text-xs font-medium text-ink-700">
                  {c.name}
                  {!c.active && " (nonaktif)"}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Wilayah layanan">
          {areas.length === 0 ? (
            <p className="mb-3 text-xs text-[var(--muted)]">Belum ada wilayah.</p>
          ) : (
            <ul className="mb-3 flex flex-wrap gap-1.5">
              {areas.map((a) => (
                <li key={a.id} className="rounded-full border border-[var(--border-strong)] bg-white px-2.5 py-1 text-xs font-medium text-ink-700">
                  {a.code} · {a.name}
                </li>
              ))}
            </ul>
          )}
          {hasPermission(user.role, "area.write") && <AreaForm />}
        </Card>

        <Card title="Kategori pelanggan">
          {categories.length === 0 ? (
            <p className="mb-3 text-xs text-[var(--muted)]">Belum ada kategori.</p>
          ) : (
            <ul className="mb-3 flex flex-wrap gap-1.5">
              {categories.map((c) => (
                <li key={c.id} className="rounded-full border border-[var(--border-strong)] bg-white px-2.5 py-1 text-xs font-medium text-ink-700">
                  {c.code} · {c.name}
                </li>
              ))}
            </ul>
          )}
          {hasPermission(user.role, "customer.write") && <CategoryForm />}
        </Card>

        <Card title="Tarif aktif" className="lg:col-span-2">
          {tariffs.length === 0 ? (
            <p className="text-xs text-[var(--muted)]">Belum ada tarif aktif. Tambahkan di halaman Tarif Air.</p>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Paket</Th>
                  <Th>Kategori</Th>
                  <Th className="text-right">Tarif per m³</Th>
                </tr>
              </thead>
              <tbody>
                {tariffs.map((t) => (
                  <tr key={t.id}>
                    <Td className="text-sm">{t.name}</Td>
                    <Td className="text-xs">{t.category?.name ?? "—"}</Td>
                    <Td className="text-right text-sm">{formatRupiah(t.pricePerM3)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>

        <Card title="Pengguna sistem" className="lg:col-span-2">
          <Table>
            <thead>
              <tr>
                <Th>Nama</Th>
                <Th>Email</Th>
                <Th>Peran</Th>
                <Th>Status</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <Td className="text-sm">{u.name}</Td>
                  <Td className="text-xs">{u.email}</Td>
                  <Td className="text-xs">{u.role}</Td>
                  <Td>
                    <Badge tone={u.status === "ACTIVE" ? "ok" : "neutral"}>{u.status === "ACTIVE" ? "Aktif" : "Nonaktif"}</Badge>
                  </Td>
                  <Td className="text-right">
                    {canManageUsers && u.id !== user.id && <ToggleUserForm id={u.id} active={u.status === "ACTIVE"} />}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
          {canManageUsers && (
            <div className="mt-4 border-t pt-4">
              <h4 className="mb-2 text-sm font-semibold">Buat pengguna baru</h4>
              <UserForm />
            </div>
          )}
        </Card>
      </div>
    </>
  );
}
