import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { navForRole, roleLabel } from "@/lib/rbac";
import { getSettings } from "@/lib/settings";
import { prisma } from "@/lib/db";
import { AppShell } from "@/components/shell";

export const metadata: Metadata = { title: { default: "Dashboard", template: "%s · PAM Mandiri Annur" } };

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  const [settings, notifCount] = await Promise.all([
    getSettings(),
    prisma.notification.count({ where: { readAt: null, OR: [{ userId: user.id }, { userId: null }] } }),
  ]);
  const items = navForRole(user.role);

  return (
    <AppShell
      items={items}
      orgName={settings.orgName ?? "PAM Mandiri Annur"}
      roleLabel={roleLabel(user.role)}
      userName={user.name}
      userEmail={user.email}
      notifCount={notifCount}
    >
      {children}
    </AppShell>
  );
}
