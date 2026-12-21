"use client";

import { useActionState, useState } from "react";
import { Eye } from "lucide-react";
import {
  previewWhatsappTemplateAction,
  saveWhatsappTemplateAction,
  type TemplatePreviewState,
} from "@/app/actions/whatsapp";
import { emptyAction } from "@/lib/action-state";
import { FormMessage, SubmitButton } from "@/components/form";
import { Badge, Card, cx, inputClass } from "@/components/ui";

const EMPTY_PREVIEW: TemplatePreviewState = emptyAction;

export function TemplateEditor({
  main,
  item,
  mainPlaceholders,
  itemPlaceholders,
  required,
  canManage,
}: {
  main: string;
  item: string;
  mainPlaceholders: readonly string[];
  itemPlaceholders: readonly string[];
  required: readonly string[];
  canManage: boolean;
}) {
  const [mainValue, setMainValue] = useState(main);
  const [itemValue, setItemValue] = useState(item);
  const [saveState, saveAction] = useActionState(saveWhatsappTemplateAction, emptyAction);
  const [previewState, previewAction] = useActionState(previewWhatsappTemplateAction, EMPTY_PREVIEW);

  const usedInMain = new Set([...mainValue.matchAll(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g)].map((m) => m[1]));

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="space-y-4">
        <Card title="Template pesan utama" description="Kerangka pesan yang dikirim ke pelanggan.">
          <form action={saveAction} className="space-y-3">
            <FormMessage error={saveState.error} success={saveState.success} />
            <label className="block">
              <span className="mb-1.5 block text-[13px] font-medium text-ink-700">Isi template</span>
              <textarea
                name="main"
                value={mainValue}
                onChange={(e) => setMainValue(e.target.value)}
                rows={18}
                readOnly={!canManage}
                className={cx(inputClass, "resize-y font-mono text-[12.5px] leading-relaxed")}
              />
            </label>

            <div className="space-y-1.5">
              <p className="text-[11px] font-medium tracking-wide text-[var(--muted)] uppercase">
                Placeholder tersedia
              </p>
              <div className="flex flex-wrap gap-1.5">
                {mainPlaceholders.map((p) => (
                  <span
                    key={p}
                    className={cx(
                      "rounded-md px-1.5 py-0.5 font-mono text-[11px]",
                      usedInMain.has(p) ? "bg-aqua-100 text-aqua-700" : "bg-ink-50 text-ink-500"
                    )}
                  >
                    {`{{${p}}}`}
                  </span>
                ))}
              </div>
              <p className="text-[11px] text-[var(--muted)]">
                Wajib dipakai:{" "}
                {required.map((r) => (
                  <span key={r} className="mr-1 font-mono">
                    {`{{${r}}}`}
                  </span>
                ))}
              </p>
            </div>

            <label className="block">
              <span className="mb-1.5 block text-[13px] font-medium text-ink-700">
                Format rincian per tagihan ({`{{daftar_tagihan}}`})
              </span>
              <textarea
                name="item"
                value={itemValue}
                onChange={(e) => setItemValue(e.target.value)}
                rows={9}
                readOnly={!canManage}
                className={cx(inputClass, "resize-y font-mono text-[12.5px] leading-relaxed")}
              />
            </label>

            <div className="space-y-1.5">
              <p className="text-[11px] font-medium tracking-wide text-[var(--muted)] uppercase">
                Placeholder rincian
              </p>
              <div className="flex flex-wrap gap-1.5">
                {itemPlaceholders.map((p) => (
                  <span key={p} className="rounded-md bg-ink-50 px-1.5 py-0.5 font-mono text-[11px] text-ink-500">
                    {`{{${p}}}`}
                  </span>
                ))}
              </div>
            </div>

            {canManage && (
              <div className="flex flex-wrap gap-2">
                <SubmitButton pendingText="Menyimpan…">Simpan template</SubmitButton>
              </div>
            )}
          </form>
        </Card>

        <Card title="Pratinjau" description="Data contoh — bukan data pelanggan sungguhan.">
          <form action={previewAction} className="space-y-3">
            <input type="hidden" name="main" value={mainValue} />
            <input type="hidden" name="item" value={itemValue} />
            <FormMessage error={previewState.error} />
            {previewState.warnings && previewState.warnings.length > 0 && (
              <ul className="space-y-1 text-[11px] text-warn-600">
                {previewState.warnings.map((w) => (
                  <li key={w}>• {w}</li>
                ))}
              </ul>
            )}
            <SubmitButton pendingText="Menyiapkan pratinjau…" variant="ghost">
              <Eye size={15} aria-hidden /> Tampilkan pratinjau
            </SubmitButton>
          </form>
        </Card>
      </div>

      <div className="space-y-4 lg:sticky lg:top-4 lg:self-start">
        <Card title="Hasil pratinjau" description="Tampilan pesan WhatsApp dengan data contoh.">
          {previewState.preview ? (
            <div className="rounded-2xl bg-[#e5ddd5] p-3">
              <div className="ml-auto max-w-[92%] rounded-xl rounded-tr-sm bg-[#dcf8c6] px-3 py-2.5 text-[13px] leading-relaxed whitespace-pre-wrap text-ink-900 shadow-sm">
                {previewState.preview}
              </div>
            </div>
          ) : (
            <p className="text-sm text-[var(--muted)]">
              Tekan <span className="font-medium">Tampilkan pratinjau</span> untuk melihat hasil render template
              dengan data contoh.
            </p>
          )}
        </Card>

        <Card title="Catatan">
          <ul className="space-y-2 text-xs text-[var(--muted)]">
            <li className="flex gap-2">
              <Badge tone="info">1</Badge>
              <span>Semua nilai diambil dari database saat pesan dikirim; template hanya kerangka teks.</span>
            </li>
            <li className="flex gap-2">
              <Badge tone="info">2</Badge>
              <span>
                Placeholder tidak dikenal akan ditolak saat menyimpan agar tidak muncul teks aneh pada pesan
                pelanggan.
              </span>
            </li>
            <li className="flex gap-2">
              <Badge tone="warn">3</Badge>
              <span>Perubahan template hanya berlaku untuk pengiriman berikutnya, bukan pesan yang sudah terkirim.</span>
            </li>
          </ul>
        </Card>
      </div>
    </div>
  );
}
