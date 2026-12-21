import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

// Semua halaman dirender dinamis supaya CSP nonce dari src/proxy.ts bisa
// disuntikkan framework ke tag <script>. Tanpa ini, halaman yang di-prerender
// statis (mis. /forgot-password, 404) tidak mendapat nonce dan script-nya
// diblokir CSP. Halaman aplikasi ini memang bergantung data DB.
export const dynamic = "force-dynamic";

const appSans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  display: "swap",
  weight: ["400", "500", "600", "700"],
  variable: "--font-app-sans",
});

export const metadata: Metadata = {
  title: {
    default: "PAM Mandiri Annur",
    template: "%s · PAM Mandiri Annur",
  },
  description: "Sistem informasi pengelolaan air minum PAM Mandiri Annur.",
};

export const viewport: Viewport = {
  themeColor: "#123B50",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id" className={`${appSans.variable} h-full antialiased`}>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
