/**
 * HARNESS PENGUJIAN — hanya untuk simulasi operasional.
 *
 * Route ini menjalankan server action yang sama seperti tombol di UI, memakai
 * cookie sesi dari request, sehingga RBAC dan validasi backend ikut teruji.
 *
 * FILE INI SENGAJA TIDAK BERADA DI src/app/api/. Dia tidak pernah ikut build
 * produksi. Untuk memakainya (hanya di database _test), jalankan:
 *   node --env-file=.env.test scripts/sim/harness.mjs install
 * lalu hapus lagi dengan `... harness.mjs uninstall` sebelum build produksi.
 *
 * Tetap 404 kecuali:
 *   - process.env.PAM_TEST_HARNESS === "1", dan
 *   - DATABASE_URL menunjuk database yang namanya berakhiran "_test".
 */

import { NextResponse } from "next/server";
import * as customerActions from "@/app/actions/customers";
import * as employeeActions from "@/app/actions/employees";
import * as periodActions from "@/app/actions/periods";
import * as readingActions from "@/app/actions/readings";
import * as tariffActions from "@/app/actions/tariffs";
import * as invoiceActions from "@/app/actions/invoices";
import * as paymentActions from "@/app/actions/payments";
import * as complaintActions from "@/app/actions/complaints";
import * as workOrderActions from "@/app/actions/workorders";
import * as inventoryActions from "@/app/actions/inventory";
import * as cashActions from "@/app/actions/cash";
import * as settingsActions from "@/app/actions/settings";
import * as authActions from "@/app/actions/auth";
import { emptyAction } from "@/lib/action-state";

export const dynamic = "force-dynamic";

type FormAction = (prev: never, formData: FormData) => Promise<unknown>;

const ACTIONS: Record<string, FormAction> = {
  "customer.create": customerActions.createCustomerAction as unknown as FormAction,
  "customer.update": customerActions.updateCustomerAction as unknown as FormAction,
  "customer.archive": customerActions.archiveCustomerAction as unknown as FormAction,
  "employee.create": employeeActions.createEmployeeAction as unknown as FormAction,
  "employee.toggle": employeeActions.toggleEmployeeAction as unknown as FormAction,
  "period.create": periodActions.createPeriodAction as unknown as FormAction,
  "period.close": periodActions.closePeriodAction as unknown as FormAction,
  "period.reopen": periodActions.reopenPeriodAction as unknown as FormAction,
  "reading.record": readingActions.recordReadingAction as unknown as FormAction,
  "reading.review": readingActions.reviewReadingAction as unknown as FormAction,
  "tariff.create": tariffActions.createTariffPlanAction as unknown as FormAction,
  "tariff.toggle": tariffActions.toggleTariffPlanAction as unknown as FormAction,
  "tariff.retire": tariffActions.retireTariffPlanAction as unknown as FormAction,
  "invoice.generate": invoiceActions.generateInvoicesAction as unknown as FormAction,
  "invoice.cancel": invoiceActions.cancelInvoiceAction as unknown as FormAction,
  "invoice.overdue": invoiceActions.markOverdueAction as unknown as FormAction,
  "payment.record": paymentActions.recordPaymentAction as unknown as FormAction,
  "payment.void": paymentActions.voidPaymentAction as unknown as FormAction,
  "complaint.create": complaintActions.createComplaintAction as unknown as FormAction,
  "complaint.status": complaintActions.updateComplaintStatusAction as unknown as FormAction,
  "complaint.assign": complaintActions.assignComplaintAction as unknown as FormAction,
  "workorder.create": workOrderActions.createWorkOrderAction as unknown as FormAction,
  "workorder.update": workOrderActions.updateWorkOrderAction as unknown as FormAction,
  "workorder.material": workOrderActions.addWorkOrderMaterialAction as unknown as FormAction,
  "inventory.create": inventoryActions.createInventoryItemAction as unknown as FormAction,
  "inventory.stock": inventoryActions.stockMovementAction as unknown as FormAction,
  "cash.expense": cashActions.createExpenseAction as unknown as FormAction,
  "cash.category": cashActions.createExpenseCategoryAction as unknown as FormAction,
  "cash.account": cashActions.createCashAccountAction as unknown as FormAction,
  "settings.org": settingsActions.updateOrgSettingsAction as unknown as FormAction,
  "settings.paymentMethod": settingsActions.createPaymentMethodAction as unknown as FormAction,
  "settings.area": settingsActions.createAreaAction as unknown as FormAction,
  "settings.category": settingsActions.createCategoryAction as unknown as FormAction,
  "settings.user": settingsActions.createUserAction as unknown as FormAction,
  "settings.userToggle": settingsActions.toggleUserStatusAction as unknown as FormAction,
  "auth.login": authActions.loginAction as unknown as FormAction,
  "auth.logout": authActions.logoutAction as unknown as FormAction,
};

function enabled(): boolean {
  if (process.env.PAM_TEST_HARNESS !== "1") return false;
  const url = process.env.DATABASE_URL ?? "";
  const dbName = url.split("?")[0]?.split("/").pop() ?? "";
  return dbName.endsWith("_test");
}

export async function POST(request: Request): Promise<Response> {
  if (!enabled()) return new NextResponse("Not found", { status: 404 });

  let body: { action?: string; form?: Record<string, string> };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Body bukan JSON." }, { status: 400 });
  }

  const name = body.action ?? "";
  const fn = ACTIONS[name];
  if (!fn) return NextResponse.json({ error: `Aksi tidak dikenal: ${name}` }, { status: 400 });

  const formData = new FormData();
  for (const [key, value] of Object.entries(body.form ?? {})) formData.append(key, String(value));

  try {
    const result = (await fn(emptyAction as never, formData)) as { error?: string; success?: string };
    return NextResponse.json({ ok: !result?.error, result });
  } catch (e) {
    // Server action yang memanggil redirect() melempar error khusus NEXT_REDIRECT;
    // itu berarti aksi berhasil dan cookie sesi sudah diatur.
    const digest = (e as { digest?: string } | null)?.digest;
    if (typeof digest === "string" && digest.startsWith("NEXT_REDIRECT")) {
      const location = digest.split(";")[2] ?? null;
      return NextResponse.json({ ok: true, result: { redirectedTo: location } });
    }
    // Action bisa melempar untuk kasus khusus (mis. tombol tanpa form).
    return NextResponse.json({ ok: false, thrown: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
