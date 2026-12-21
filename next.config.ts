import type { NextConfig } from "next";

/**
 * Security headers umum. Content-Security-Policy TIDAK diatur di sini karena
 * butuh nonce per-request; lihat `src/proxy.ts` (Next 16 proxy). Menaruh CSP
 * juga di sini akan menghasilkan dua header CSP yang saling berlawanan.
 */
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Baileys memuat dependensi opsional (better-sqlite3, jimp, sharp) lewat dynamic import.
  // Paket ini dijalankan sebagai modul Node eksternal agar bundler tidak mencarinya.
  serverExternalPackages: ["@whiskeysockets/baileys", "qrcode"],
  poweredByHeader: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  experimental: {
    serverActions: {
      bodySizeLimit: "4mb",
    },
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // Halaman yang menyentuh token/kredensial: jangan sampai di-cache atau
      // membawa referrer ke pihak lain.
      {
        source: "/reset-password",
        headers: [
          { key: "Cache-Control", value: "no-store, max-age=0" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
      {
        source: "/forgot-password",
        headers: [{ key: "Cache-Control", value: "no-store, max-age=0" }],
      },
      {
        source: "/login",
        headers: [{ key: "Cache-Control", value: "no-store, max-age=0" }],
      },
    ];
  },
};

export default nextConfig;
