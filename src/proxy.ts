import { NextResponse, type NextRequest } from "next/server";

/**
 * CSP dengan nonce per-request (Next 16 `proxy.ts`, dulu `middleware.ts`).
 *
 * Next membaca header `Content-Security-Policy` dari request dan memakai nonce
 * di dalamnya untuk semua <script> yang disuntikkan framework, jadi
 * `script-src` tidak lagi butuh 'unsafe-inline'. 'strict-dynamic' membuat
 * script yang dimuat oleh script ber-nonce tetap boleh jalan (chunk Next).
 *
 * Yang MASIH longgar (jujur, jangan diklaim ketat):
 * - `style-src` tetap 'unsafe-inline' karena aplikasi memakai style/atribut
 *   inline (React style props, Tailwind hasil runtime). Nonce style tidak
 *   praktis dipakai di sini. Risiko residual: eksfiltrasi via CSS, bukan XSS.
 * - Browser lama tanpa dukungan nonce akan jatuh ke daftar host `'self'`.
 *
 * Karena nonce dibuat per request, halaman yang dilalui proxy menjadi dinamis.
 * Aplikasi ini memang hampir seluruhnya dinamis (data DB), jadi dampaknya kecil.
 */

const isDev = process.env.NODE_ENV !== "production";

function buildCsp(nonce: string): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

function makeNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

export function proxy(request: NextRequest) {
  const nonce = makeNonce();
  const csp = buildCsp(nonce);

  const requestHeaders = new Headers(request.headers);
  // Next memakai header ini untuk menempelkan nonce ke script framework.
  requestHeaders.set("content-security-policy", csp);
  requestHeaders.set("x-nonce", nonce);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("content-security-policy", csp);
  return response;
}

export const config = {
  // Aset statis tidak butuh CSP per-request (dan tidak boleh dibuat dinamis).
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
