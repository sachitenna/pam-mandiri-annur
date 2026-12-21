import type { Metadata } from "next";
import { requirePagePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { formatTanggal } from "@/lib/money";
import { Badge, Card, Empty, PageHeader, Table, Td, Th } from "@/components/ui";
import { EmployeeForm, ToggleEmployeeForm } from "./forms";

export const metadata: Metadata = { title: "Pekerja" };

export default async function EmployeePage() {
  const user = await requirePagePermission("employee.read");
  const employees = await prisma.employee.findMany({
    orderBy: [{ active: "desc" }, { name: "asc" }],
    include: {
      user: { select: { email: true, role: true } },
      areas: { include: { area: { select: { name: true } } } },
    },
  });

  const canWrite = hasPermission(user.role, "employee.write");

  return (
    <>
      <PageHeader
        title="Pekerja"
        description="Data petugas lapangan dan staf internal."
        action={canWrite ? <EmployeeForm /> : null}
      />

      <Card>
        {employees.length === 0 ? (
          <Empty title="Belum ada data pekerja" hint={canWrite ? "Tambahkan pekerja lewat tombol di atas." : undefined} />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Nomor</Th>
                <Th>Nama</Th>
                <Th>Jabatan</Th>
                <Th>Kontak</Th>
                <Th>Wilayah</Th>
                <Th>Akun</Th>
                <Th>Status</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {employees.map((e) => (
                <tr key={e.id}>
                  <Td className="font-mono text-xs">{e.employeeNo}</Td>
                  <Td>
                    <span className="block text-sm font-medium">{e.name}</span>
                    <span className="text-[11px] text-[var(--muted)]">Masuk {formatTanggal(e.joinedAt)}</span>
                  </Td>
                  <Td className="text-sm">{e.position}</Td>
                  <Td className="text-xs">{e.phone ?? "—"}</Td>
                  <Td className="text-xs">
                    {e.areas.length === 0 ? "—" : e.areas.map((a) => a.area.name).join(", ")}
                  </Td>
                  <Td className="text-xs">
                    {e.user ? (
                      <>
                        <span className="block">{e.user.email}</span>
                        <span className="text-[11px] text-[var(--muted)]">{e.user.role}</span>
                      </>
                    ) : (
                      "—"
                    )}
                  </Td>
                  <Td>
                    <Badge tone={e.active ? "ok" : "neutral"}>{e.active ? "Aktif" : "Nonaktif"}</Badge>
                  </Td>
                  <Td className="space-x-3 text-right whitespace-nowrap">
                    {canWrite && (
                      <>
                        <EmployeeForm
                          employee={{
                            id: e.id,
                            name: e.name,
                            position: e.position,
                            phone: e.phone,
                            address: e.address,
                            joinedAt: e.joinedAt.toISOString().slice(0, 10),
                          }}
                        />
                        <ToggleEmployeeForm id={e.id} active={e.active} name={e.name} />
                      </>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
