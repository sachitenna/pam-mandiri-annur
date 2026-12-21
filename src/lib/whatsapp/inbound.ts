import "server-only";

import { prisma } from "@/lib/db";
import { matchKeyword, normalizePhone, OPT_IN_KEYWORDS, OPT_OUT_KEYWORDS } from "./phone";

/**
 * Tangani pesan masuk dari pelanggan (khusus kata kunci opt-out / opt-in).
 * Pesan lain diabaikan — tidak ada auto-reply umum.
 */
export async function handleInboundKeyword(
  senderPhone: string,
  text: string | null | undefined
): Promise<{ reply: string | null; customerId: string | null; action: "opt_out" | "opt_in" | null }> {
  const isOut = matchKeyword(text, OPT_OUT_KEYWORDS);
  const isIn = !isOut && matchKeyword(text, OPT_IN_KEYWORDS);
  if (!isOut && !isIn) return { reply: null, customerId: null, action: null };

  const incoming = normalizePhone(senderPhone);
  if (!incoming.ok) return { reply: null, customerId: null, action: null };

  const customers = await prisma.customer.findMany({
    where: { phone: { not: null } },
    select: { id: true, phone: true, whatsappConsent: { select: { optIn: true } } },
  });
  const matched = customers.find((c) => {
    const n = normalizePhone(c.phone);
    return n.ok && n.normalized === incoming.normalized;
  });
  if (!matched) return { reply: null, customerId: null, action: null };

  const now = new Date();
  if (isOut) {
    if (matched.whatsappConsent?.optIn === false) {
      return { reply: null, customerId: matched.id, action: "opt_out" };
    }
    await prisma.whatsappConsent.upsert({
      where: { customerId: matched.id },
      create: {
        customerId: matched.id,
        optIn: false,
        source: "Balasan WhatsApp pelanggan (STOP)",
        revokedAt: now,
      },
      update: {
        optIn: false,
        source: "Balasan WhatsApp pelanggan (STOP)",
        revokedAt: now,
      },
    });
    return {
      customerId: matched.id,
      action: "opt_out",
      reply:
        "Permintaan Anda telah kami terima. Pengingat tagihan WhatsApp dari PAM MANDIRI ANNUR tidak akan dikirim lagi. Hubungi petugas PAM apabila ingin mengaktifkannya kembali.",
    };
  }

  await prisma.whatsappConsent.upsert({
    where: { customerId: matched.id },
    create: {
      customerId: matched.id,
      optIn: true,
      source: "Balasan WhatsApp pelanggan (MULAI/YA)",
      consentedAt: now,
      revokedAt: null,
    },
    update: {
      optIn: true,
      source: "Balasan WhatsApp pelanggan (MULAI/YA)",
      consentedAt: now,
      revokedAt: null,
    },
  });
  return {
    customerId: matched.id,
    action: "opt_in",
    reply: "Terima kasih. Pengingat tagihan WhatsApp dari PAM MANDIRI ANNUR akan dikirim kembali.",
  };
}
