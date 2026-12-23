import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import { apiList } from "tests/helper/api";
import {
  type ChargeItemRead,
  createChargeItemDefinition,
  getInvoice,
} from "tests/helper/billing";
import {
  chargeItemRow,
  expectRowCells,
  gotoAccountTab,
  inr,
  searchAndPickDefinition,
} from "tests/helper/chargeItems";
import { createTestEncounter } from "tests/helper/encounter";
import {
  createBillingPatient,
  invoiceSummary,
  submitCreateInvoice,
} from "tests/helper/invoices";
import { gotoPaymentPage, recordInvoicePayment } from "tests/helper/payments";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import {
  completeServiceRequestViaApi,
  LAB_TESTS,
  type LabOrder,
  openServiceRequest,
  orderLabTest,
  requestCard,
} from "./specimen";

test.use({ storageState: "tests/.auth/staff.json" });

const facilityId = getFacilityId();

function listOrderChargeItems(order: LabOrder) {
  return apiList<ChargeItemRead>(
    `/api/v1/facility/${facilityId}/charge_item/?service_resource=service_request&service_resource_id=${order.id}`,
  );
}

/** A patient with an open account and an active Urinalysis order. */
async function seedOrder(prefix: string) {
  const patient = await createBillingPatient(facilityId, prefix);
  const encounterId = await createTestEncounter(facilityId, patient.patientId);
  const order = await orderLabTest(
    facilityId,
    encounterId,
    LAB_TESTS.urinalysis,
  );
  return { patient, order };
}

/** Adds `title` from the request header's Add Charge Items sheet. */
async function addFromHeader(
  page: Page,
  order: LabOrder,
  title: string,
  quantity?: string,
) {
  const card = requestCard(page, order.title);
  await card.getByRole("button", { name: /^Add Charge Items/ }).click();
  const sheet = page.getByRole("dialog", { name: "Add Charge Items" });
  await expect(sheet).toBeVisible();
  await searchAndPickDefinition(page, sheet, title);
  if (quantity) {
    await chargeItemRow(sheet, title).getByRole("spinbutton").fill(quantity);
  }
  const added = expectToast(page, "Charge Items added successfully");
  await sheet.getByRole("button", { name: /^Add Items/ }).click();
  await added;
  await expect(sheet).toBeHidden();
}

test.describe("Charge items of a service request", () => {
  test("Add Charge Items in the request header adds a billable item to the request and the account", async ({
    page,
  }) => {
    const { patient, order } = await seedOrder("SR Charge Add");
    const definition = await createChargeItemDefinition(facilityId, {
      title: `E2E SR extra ${faker.string.alphanumeric(8)}`,
      amount: "40",
    });
    const card = requestCard(page, order.title);

    await test.step("The request starts with its test's one charge item", async () => {
      await openServiceRequest(page, order);
      await expect(
        card.getByRole("button", { name: "1 Charge Item", exact: true }),
      ).toBeVisible();
    });

    await test.step("Add the definition with quantity 2", async () => {
      await addFromHeader(page, order, definition.title, "2");
      await expect(
        card.getByRole("button", { name: "2 Charge Items", exact: true }),
      ).toBeVisible();
    });

    await test.step("The item is Billable under the request", async () => {
      await card
        .getByRole("button", { name: "2 Charge Items", exact: true })
        .click();
      const item = card
        .locator("div")
        .filter({ hasText: definition.title })
        .filter({ hasText: "Billable" })
        .last();
      await expect(item).toBeVisible();
      await expect(item).toContainText(inr(80));
    });

    await test.step("The account lists it as Billable, quantity 2", async () => {
      const panel = await gotoAccountTab(
        page,
        facilityId,
        patient.account.id,
        "charge_items",
      );
      await expectRowCells(
        panel.getByRole("table"),
        chargeItemRow(panel, definition.title),
        { Quantity: "2.00", Total: inr(80), Status: "Billable" },
      );
      const items = await listOrderChargeItems(order);
      const added = items.find(({ title }) => title === definition.title);
      expect(added).toMatchObject({ status: "billable" });
      expect(Number(added?.quantity)).toBe(2);
    });
  });

  test("a completed request does not offer Add Charge Items", async ({
    page,
  }) => {
    const { order } = await seedOrder("SR Charge Completed");
    await completeServiceRequestViaApi(facilityId, order.id);
    const card = requestCard(page, order.title);

    await test.step("Open the completed request", async () => {
      await openServiceRequest(page, order);
      await expect(card.getByText("Completed", { exact: true })).toBeVisible();
    });

    await test.step("It lists its charge item but offers no Add Charge Items", async () => {
      await expect(
        card.getByRole("button", { name: "1 Charge Item", exact: true }),
      ).toBeVisible();
      await expect(
        card.getByRole("button", { name: /^Add Charge Items/ }),
      ).toHaveCount(0);
    });
  });

  test("the header line counts the items and their total, and shows Paid once the invoice is paid", async ({
    page,
  }) => {
    test.slow();
    const { order } = await seedOrder("SR Charge Paid");
    const definition = await createChargeItemDefinition(facilityId, {
      title: `E2E SR paid ${faker.string.alphanumeric(8)}`,
      amount: "60",
    });
    const card = requestCard(page, order.title);
    const requestPath = `/facility/${facilityId}/service_requests/${order.id}`;
    let total = 0;

    await test.step("Add a second item from the header", async () => {
      await openServiceRequest(page, order);
      await addFromHeader(page, order, definition.title);
    });

    await test.step("The line shows 2 Charge Items, their total and 2 unpaid", async () => {
      const items = await listOrderChargeItems(order);
      expect(items).toHaveLength(2);
      total = items.reduce((sum, item) => sum + Number(item.total_price), 0);
      await expect(
        card.getByRole("button", { name: "2 Charge Items", exact: true }),
      ).toBeVisible();
      await expect(card.getByText(inr(total), { exact: true })).toBeVisible();
      await expect(card.getByText("2 unpaid", { exact: true })).toBeVisible();
    });

    let invoiceId = "";

    await test.step("Create Invoice from the header invoices both items", async () => {
      await card.getByRole("button", { name: /^Create Invoice/ }).click();
      const sheet = page.getByRole("dialog", { name: "Create Invoice" });
      await expect(sheet.getByText("Selected 2 items.")).toBeVisible();
      await submitCreateInvoice(
        page,
        facilityId,
        sheet.getByRole("button", { name: /^Create Invoice/ }),
      );
      await expectToast(page, "Invoice Created Successfully");
      await expect(page).toHaveURL(/\/billing\/invoices\/[0-9a-f-]{36}\?/);
      invoiceId = new URL(page.url()).pathname.split("/").pop()!;
      // Reload it (keeping the way back) once the payment form is ready.
      await gotoPaymentPage(page, page.url(), () =>
        expect(
          page.getByRole("button", { name: /^Issue Invoice/ }),
        ).toBeVisible(),
      );
    });

    await test.step("Issue the invoice and pay it in full", async () => {
      await page.getByRole("button", { name: /^Issue Invoice/ }).click();
      await expectToast(page, "Invoice updated successfully");
      const payment = await recordInvoicePayment(page);
      await expectToast(page, "Invoice marked as balanced");
      await payment
        .getByRole("button", { name: "Close", exact: true })
        .last()
        .click();
      await expect(payment).toBeHidden();
      await expect(invoiceSummary(page)).toContainText("Balanced");
      expect((await getInvoice(facilityId, invoiceId)).status).toBe("balanced");
    });

    await test.step("Back on the request, the line shows Paid", async () => {
      await page
        .getByRole("alert")
        .filter({ hasText: "Invoice Created" })
        .getByRole("button", { name: /^Back to Service Request/ })
        .click();
      await expect(page).toHaveURL(requestPath);
      await expect(
        card.getByRole("button", { name: "2 Charge Items", exact: true }),
      ).toBeVisible();
      await expect(card.getByText("Paid", { exact: true })).toBeVisible();
      await expect(card.getByText(/\d+ unpaid/)).toHaveCount(0);
      await expect(card.getByText(inr(total), { exact: true })).toBeVisible();
      const items = await listOrderChargeItems(order);
      expect(items.map(({ status }) => status)).toEqual(["paid", "paid"]);
    });
  });
});
