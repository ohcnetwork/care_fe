import { faker } from "@faker-js/faker";
import {
  type APIRequestContext,
  expect,
  type Page,
  test,
} from "@playwright/test";
import { retryLockedBillingWrites } from "tests/facility/services/pharmacy/pharmacySetup";
import {
  createAccount,
  getInvoice,
  listChargeItems,
} from "tests/helper/billing";
import { seedStock } from "tests/helper/inventory";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { getFacilityId } from "tests/support/facilityId";

import {
  addDrawerItem,
  createDispensary,
  openDispenseDrawer,
  openDispenseHistory,
} from "./dispenseDrawer";

// Staff dispense from the encounter; the admin (API helpers) seeds the data.
test.use({ storageState: "tests/.auth/staff.json" });

/**
 * Serves `/runtime-env.js` as a deployment that turns the setting on would
 * (docs/runtime-configuration.md): the app reads it before it starts.
 */
async function enableAutoInvoice(page: Page) {
  await page.route("**/runtime-env.js", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: 'window.__CARE_RUNTIME_ENV__ = { REACT_ENABLE_AUTO_INVOICE_AFTER_DISPENSE: "true" };',
    }),
  );
}

test.describe("Invoice after dispensing from an encounter", () => {
  let facilityId: string;
  let patientId: string;
  let encounterUrl: string;
  let accountId: string;

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    let encounterId: string;
    ({ patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId));
    encounterUrl = `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}`;
    ({ id: accountId } = await createAccount(facilityId, patientId, {
      name: `E2E Dispense account ${faker.string.alphanumeric(8)}`,
    }));
  });

  // retryLockedBillingWrites answers billing writes with route.fetch(); wait
  // for one still in flight so it can't fail the test after it ends.
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: "wait" });
  });

  /** Dispenses 1 tablet of a new priced medicine from the drawer. */
  async function dispensePricedItem(page: Page, request: APIRequestContext) {
    const dispensary = await createDispensary(request, facilityId);
    const medicine = await seedStock({
      locationId: dispensary.id,
      productType: "medication",
      quantity: 5,
      price: "25",
    });
    const panel = await openDispenseHistory(page, encounterUrl);
    const drawer = await openDispenseDrawer(page, panel, dispensary);
    const row = await addDrawerItem(
      page,
      drawer,
      medicine.productKnowledge.name,
    );
    await expect(row.getByRole("spinbutton")).toHaveValue("1");
    await drawer.getByRole("button", { name: /^Confirm Dispense/ }).click();
    await expect(
      page
        .locator("li[data-sonner-toast]")
        .filter({ hasText: "Items dispensed successfully" }),
    ).toBeVisible();
    await expect(drawer).toBeHidden();
    return { medicine, panel };
  }

  test("with the setting on, the dispensed item is invoiced and the invoice opens", async ({
    page,
    request,
  }) => {
    await enableAutoInvoice(page);
    // The invoice is numbered under a facility-wide lock other specs take.
    await retryLockedBillingWrites(page, facilityId);
    const { medicine } = await dispensePricedItem(page, request);

    await test.step("The invoice is issued and opens with the item", async () => {
      await expect(
        page
          .locator("li[data-sonner-toast]")
          .filter({ hasText: "Invoice issued successfully" }),
      ).toBeVisible();
      await page.waitForURL(
        new RegExp(`/facility/${facilityId}/billing/invoices/[0-9a-f-]{36}\\?`),
      );
      const invoiceId = new URL(page.url()).pathname.split("/").at(-1)!;
      await expect(
        page.getByText(medicine.productKnowledge.name).first(),
      ).toBeVisible();

      const invoice = await getInvoice(facilityId, invoiceId);
      expect(invoice.status).toBe("issued");
      expect(invoice.account.id).toBe(accountId);
      expect(Number(invoice.total_gross)).toBe(25);
      const [chargeItem] = await listChargeItems(facilityId, accountId);
      expect(chargeItem.paid_invoice?.id).toBe(invoiceId);
      expect(invoice.charge_items.map(({ id }) => id)).toEqual([chargeItem.id]);
    });
  });

  test("with the setting off (the default), no invoice is created", async ({
    page,
    request,
  }) => {
    const invoiceCreates: string[] = [];
    page.on("request", (sent) => {
      if (
        sent.method() === "POST" &&
        new URL(sent.url()).pathname ===
          `/api/v1/facility/${facilityId}/invoice/`
      ) {
        invoiceCreates.push(sent.url());
      }
    });
    const { panel } = await dispensePricedItem(page, request);

    await test.step("The drawer just closes on the encounter", async () => {
      await expect(panel.getByRole("link", { name: "View Order" })).toHaveCount(
        1,
      );
      await expect(page).toHaveURL(new RegExp(`${encounterUrl}/medicines`));
      await expect(
        page
          .locator("li[data-sonner-toast]")
          .filter({ hasText: "Invoice issued successfully" }),
      ).toHaveCount(0);
      expect(invoiceCreates).toHaveLength(0);
      const chargeItems = await listChargeItems(facilityId, accountId);
      expect(chargeItems).toHaveLength(1);
      expect(chargeItems[0].status).toBe("billable");
      expect(chargeItems[0].paid_invoice ?? null).toBeNull();
    });
  });
});
