import type { Metadata } from "next";
import Link from "next/link";
import { requirePagePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/rbac";
import { getTemplates } from "@/lib/whatsapp/service";
import { ITEM_PLACEHOLDERS, MAIN_PLACEHOLDERS, REQUIRED_MAIN_PLACEHOLDERS } from "@/lib/whatsapp/template";
import { Notice, PageHeader } from "@/components/ui";
import { TemplateEditor } from "./editor";

export const metadata: Metadata = { title: "Template Pesan WhatsApp" };
export const dynamic = "force-dynamic";

export default async function WhatsappTemplatePage() {
  const user = await requirePagePermission("whatsapp.read");
  const canManage = hasPermission(user.role, "whatsapp.manage");
  const templates = await getTemplates();

  return (
    <>
      <PageHeader
        title="Template Pesan WhatsApp"
        description="Atur kerangka pesan tagihan yang dikirim ke pelanggan."
        action={
          <Link
            href="/pengaturan/whatsapp"
            className="tap text-sm font-medium text-aqua-600 underline-offset-2 transition-colors hover:text-aqua-700 hover:underline"
          >
            ← Integrasi WhatsApp
          </Link>
        }
      />

      {!canManage && (
        <div className="mb-4">
          <Notice tone="info">Anda hanya dapat melihat template. Perubahan memerlukan izin mengelola WhatsApp.</Notice>
        </div>
      )}

      <TemplateEditor
        main={templates.main}
        item={templates.item}
        mainPlaceholders={MAIN_PLACEHOLDERS}
        itemPlaceholders={ITEM_PLACEHOLDERS}
        required={REQUIRED_MAIN_PLACEHOLDERS}
        canManage={canManage}
      />
    </>
  );
}
