/**
 * Gerbang bootstrap administrator.
 *
 * Setup mandiri (pengunjung pertama membuat Super Admin lewat /setup) hanya
 * boleh hidup di pengembangan/pengujian. Di production, akun administrator
 * dibuat operator lewat CLI: `node scripts/set-admin.mjs`.
 *
 * Modul ini murni (tanpa akses database) supaya bisa diuji langsung.
 */

export type EnvLike = Record<string, string | undefined>;

export function isProduction(env: EnvLike = process.env): boolean {
  return env.NODE_ENV === "production";
}

/**
 * Apakah halaman/aksi setup publik boleh membuat Super Admin pertama?
 * Selalu false di production. Di luar production bisa dimatikan eksplisit
 * dengan PAM_ALLOW_PUBLIC_SETUP=0 (mis. saat menguji perilaku production).
 */
export function publicSetupEnabled(env: EnvLike = process.env): boolean {
  if (isProduction(env)) return false;
  if (env.PAM_ALLOW_PUBLIC_SETUP === "0") return false;
  return true;
}
