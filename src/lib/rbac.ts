import type { Role } from "@prisma/client";

/** Katalog permission granular. Dipakai di backend, bukan hanya UI. */
export type Permission =
  | "dashboard.view"
  | "customer.read"
  | "customer.write"
  | "customer.delete"
  | "employee.read"
  | "employee.write"
  | "area.write"
  | "reading.read"
  | "reading.write"
  | "reading.verify"
  | "tariff.read"
  | "tariff.write"
  | "invoice.read"
  | "invoice.generate"
  | "invoice.approve"
  | "invoice.cancel"
  | "payment.read"
  | "payment.write"
  | "payment.void"
  | "cash.read"
  | "cash.write"
  | "complaint.read"
  | "complaint.write"
  | "complaint.assign"
  | "workorder.read"
  | "workorder.write"
  | "inventory.read"
  | "inventory.write"
  | "report.read"
  | "settings.read"
  | "settings.write"
  | "user.manage"
  | "audit.read"
  | "notification.read"
  | "whatsapp.read"
  | "whatsapp.send"
  | "whatsapp.manage";

/**
 * Peran staf yang boleh memakai aplikasi. Aplikasi ini internal: pelanggan
 * hanya data, bukan pengguna. Nilai enum `CUSTOMER` yang masih ada di skema
 * Prisma (warisan awal) sengaja TIDAK diberi permission, tidak bisa login,
 * dan tidak punya sesi yang diakui (lihat `isStaffRole`).
 */
export const STAFF_ROLES = [
  "SUPER_ADMIN",
  "ADMIN",
  "METER_READER",
  "CASHIER",
  "TECHNICIAN",
  "SUPERVISOR",
] as const;

export type StaffRole = (typeof STAFF_ROLES)[number];

export function isStaffRole(role: Role): role is StaffRole {
  return (STAFF_ROLES as readonly Role[]).includes(role);
}

const ALL: Permission[] = [
  "dashboard.view", "customer.read", "customer.write", "customer.delete",
  "employee.read", "employee.write", "area.write", "reading.read", "reading.write",
  "reading.verify", "tariff.read", "tariff.write", "invoice.read", "invoice.generate",
  "invoice.approve", "invoice.cancel", "payment.read", "payment.write", "payment.void",
  "cash.read", "cash.write", "complaint.read", "complaint.write", "complaint.assign",
  "workorder.read", "workorder.write", "inventory.read", "inventory.write", "report.read",
  "settings.read", "settings.write", "user.manage", "audit.read", "notification.read",
  "whatsapp.read", "whatsapp.send", "whatsapp.manage",
];

export const ROLE_PERMISSIONS: Record<StaffRole, Permission[]> = {
  SUPER_ADMIN: ALL,
  ADMIN: ALL.filter((p) => p !== "user.manage" && p !== "settings.write"),
  METER_READER: [
    "dashboard.view", "reading.read", "reading.write", "customer.read", "notification.read", "whatsapp.read",
  ],
  CASHIER: [
    "dashboard.view", "invoice.read", "payment.read", "payment.write", "customer.read",
    "cash.read", "cash.write", "report.read", "notification.read", "whatsapp.read", "whatsapp.send",
  ],
  TECHNICIAN: [
    "dashboard.view", "workorder.read", "workorder.write", "complaint.read",
    "complaint.write", "inventory.read", "notification.read", "customer.read",
  ],
  SUPERVISOR: [
    "dashboard.view", "customer.read", "reading.read", "reading.verify", "invoice.read",
    "payment.read", "complaint.read", "complaint.assign", "workorder.read",
    "report.read", "audit.read", "notification.read", "employee.read", "whatsapp.read",
  ],
};

export function hasPermission(role: Role, permission: Permission): boolean {
  if (!isStaffRole(role)) return false;
  return ROLE_PERMISSIONS[role].includes(permission);
}

export type NavItem = {
  href: string;
  label: string;
  permission: Permission;
  icon: string;
};

export const NAV_ITEMS: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", permission: "dashboard.view", icon: "LayoutDashboard" },
  { href: "/pelanggan", label: "Pelanggan", permission: "customer.read", icon: "Users" },
  { href: "/pekerja", label: "Pekerja", permission: "employee.read", icon: "ContactRound" },
  { href: "/pencatatan-meter", label: "Pencatatan Meter", permission: "reading.read", icon: "Gauge" },
  { href: "/tarif", label: "Tarif Air", permission: "tariff.read", icon: "Calculator" },
  { href: "/tagihan", label: "Tagihan", permission: "invoice.read", icon: "Receipt" },
  { href: "/pembayaran", label: "Pembayaran", permission: "payment.read", icon: "Wallet" },
  { href: "/kas", label: "Kas dan Pengeluaran", permission: "cash.read", icon: "Banknote" },
  { href: "/pengaduan", label: "Pengaduan", permission: "complaint.read", icon: "MessageSquareWarning" },
  { href: "/pekerjaan-teknis", label: "Pekerjaan Teknis", permission: "workorder.read", icon: "Wrench" },
  { href: "/inventaris", label: "Inventaris", permission: "inventory.read", icon: "Package" },
  { href: "/laporan", label: "Laporan", permission: "report.read", icon: "ChartNoAxesCombined" },
  { href: "/notifikasi", label: "Notifikasi", permission: "notification.read", icon: "Bell" },
  { href: "/pengaturan", label: "Pengaturan", permission: "settings.write", icon: "Settings" },
  { href: "/pengaturan/whatsapp", label: "Integrasi WhatsApp", permission: "whatsapp.read", icon: "MessageCircle" },
  { href: "/whatsapp/riwayat", label: "Riwayat WhatsApp", permission: "whatsapp.read", icon: "History" },
  { href: "/audit-log", label: "Audit Log", permission: "audit.read", icon: "ScrollText" },
];

export function roleLabel(role: Role): string {
  return isStaffRole(role) ? ROLE_LABEL[role] : role;
}

export function navForRole(role: Role): NavItem[] {
  return NAV_ITEMS.filter((item) => hasPermission(role, item.permission));
}

export const ROLE_LABEL: Record<StaffRole, string> = {
  SUPER_ADMIN: "Super Administrator",
  ADMIN: "Administrator",
  METER_READER: "Petugas Pencatat Meter",
  CASHIER: "Kasir",
  TECHNICIAN: "Teknisi",
  SUPERVISOR: "Supervisor",
};
