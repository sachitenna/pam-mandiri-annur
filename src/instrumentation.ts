/**
 * Inisialisasi runtime server (Next.js instrumentation hook).
 * Worker antrean WhatsApp dan pemulihan sesi Baileys hanya dijalankan di runtime Node,
 * tidak di edge/browser.
 *
 * Validasi environment dilakukan paling awal: di production yang salah konfigurasi
 * harus gagal sebelum melayani request.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  const { assertConfigOrThrow } = await import("@/lib/env");
  // Saat `next build`, env produksi belum tentu lengkap (mis. APP_URL diisi
  // setelah build). Validasi keras berlaku saat runtime start, bukan build.
  if (process.env.NEXT_PHASE === "phase-production-build") {
    const { configProblems } = await import("@/lib/env");
    const problems = configProblems(process.env, true);
    if (problems.length > 0) console.warn(`[env] catatan build:\n- ${problems.join("\n- ")}`);
  } else {
    assertConfigOrThrow();
  }

  try {
    const { bootstrapWhatsapp } = await import("@/lib/whatsapp/service");
    await bootstrapWhatsapp();
  } catch (e) {
    console.error("[whatsapp] bootstrap gagal:", e instanceof Error ? e.message : "unknown");
  }
}
