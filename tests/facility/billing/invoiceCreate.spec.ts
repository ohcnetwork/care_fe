import { faker } from "@faker-js/faker";
import { createServiceRequest } from "tests/facility/patient/encounter/serviceRequests/serviceRequest";
import { apiList } from "tests/helper/api";
import {
  type ChargeItemRead,
  createAccount,
  listChargeItems,
} from "tests/helper/billing";
import { createTestEncounter } from "tests/helper/encounter";
import {
  addDefinitionChargeItems,
  chargeItemTitle,
  createBillingPatient,
  createDraftInvoice,
  invoiceHeading,
  invoiceLines,
  openAccountChargeItem,
  submitCreateInvoice,
} from "tests/helper/invoices";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";
import { expect, test } from "tests/test";

test.use({ storageState: "tests/.auth/user.json" });

// Create an invoice (flows/billing/invoice/create-invoice.mdx): the Create
// Invoice page of an account, and the Create Invoice sheet of a service
// request.

test.describe("Create an invoice", () => {
  const facilityId = getFacilityId();

  test("creates a draft invoice from the selected billable items", async ({
    page,
  }) => {
    const patient = await createBillingPatient(facilityId, "Invoice Create");
    const [kept, left] = await addDefinitionChargeItems(facilityId, patient, [
      { title: chargeItemTitle("Consultation"), amount: "120" },
      { title: chargeItemTitle("Dressing"), amount: "80" },
    ]);
    const note = `Invoice note ${faker.string.alphanumeric(8)}`;
    const invoiceTotal = page.getByText("Invoice Total").locator("..");
    const createButton = page.getByRole("button", { name: /^Create Invoice/ });

    await test.step("Open Create Invoice from the account with the i shortcut", async () => {
      await page.goto(
        `/facility/${facilityId}/billing/account/${patient.account.id}`,
      );
      await expect(
        page.getByRole("link", { name: /^Create Invoice/ }),
      ).toBeVisible();
      await page.keyboard.press("i");
      await expect(page).toHaveURL(
        `/facility/${facilityId}/billing/account/${patient.account.id}/invoices/create`,
      );
    });

    await test.step("All billable items start selected, with their total", async () => {
      await expect(page.getByText("Draft", { exact: true })).toBeVisible();
      for (const item of [kept, left]) {
        await expect(
          page
            .getByRole("row")
            .filter({ hasText: item.title })
            .getByRole("checkbox"),
        ).toBeChecked();
      }
      await expect(page.getByText("Selected 2 items.")).toBeVisible();
      await expect(invoiceTotal).toHaveText(/Invoice Total\s*₹200\.00/);
    });

    await test.step("With nothing selected, Create Invoice is disabled", async () => {
      const selectAll = page.getByRole("columnheader").getByRole("checkbox");
      await selectAll.click();
      await expect(page.getByText("No items selected")).toBeVisible();
      await expect(createButton).toBeDisabled();
      await selectAll.click();
      await expect(page.getByText("Selected 2 items.")).toBeVisible();
      await expect(createButton).toBeEnabled();
    });

    await test.step("Clearing an item changes the count and the total", async () => {
      await page
        .getByRole("row")
        .filter({ hasText: left.title })
        .getByRole("checkbox")
        .click();
      await expect(page.getByText("Selected 1 item.")).toBeVisible();
      await expect(invoiceTotal).toHaveText(/Invoice Total\s*₹120\.00/);
    });

    await test.step("Add a note and create the invoice", async () => {
      await page
        .getByRole("button", { name: /Issue Date, Payment Terms & Note/ })
        .click();
      await page.getByRole("textbox", { name: "Note" }).fill(note);
      await submitCreateInvoice(page, facilityId, createButton);
      await expectToast(page, "Invoice Created Successfully");
      await expect(page).toHaveURL(
        new RegExp(`/facility/${facilityId}/billing/invoices/[0-9a-f-]{36}$`),
      );
    });

    const invoiceId = page.url().split("/").pop()!;
    const items = await listChargeItems(facilityId, patient.account.id);
    const number = items.find((item) => item.id === kept.id)!.paid_invoice!
      .number!;

    await test.step("The new invoice is a draft with only the selected item", async () => {
      await expect(
        invoiceHeading(page, number).getByText("Draft", { exact: true }),
      ).toBeVisible();
      await expect(invoiceLines(page).getByRole("row")).toHaveCount(2);
      await expect(
        invoiceLines(page)
          .getByRole("row")
          .filter({ hasText: kept.title })
          .getByRole("cell"),
      ).toHaveText([
        "1",
        kept.title,
        "-",
        "120.00",
        "1.00",
        "0.00",
        "120.00",
        "",
      ]);
      await expect(page.getByText(note, { exact: true })).toBeVisible();
    });

    await test.step("The selected item is Billed on it, the other stays Billable", async () => {
      expect(
        items.map(({ id, status, paid_invoice }) => ({
          id,
          status,
          invoice: paid_invoice?.id ?? null,
        })),
      ).toEqual(
        expect.arrayContaining([
          { id: kept.id, status: "billed", invoice: invoiceId },
          { id: left.id, status: "billable", invoice: null },
        ]),
      );
      const keptRow = await openAccountChargeItem(
        page,
        facilityId,
        patient.account.id,
        kept.title,
      );
      await expect(keptRow).toContainText("Billed");
      await expect(keptRow.getByRole("link", { name: number })).toBeVisible();
      const leftRow = page.getByRole("row").filter({ hasText: left.title });
      await expect(leftRow).toContainText("Billable");
      await expect(leftRow.getByRole("link")).toHaveCount(0);
    });
  });

  test("shows No Billable Items Found when every item is already invoiced", async ({
    page,
  }) => {
    const patient = await createBillingPatient(facilityId, "Invoice Empty");
    const [item] = await addDefinitionChargeItems(facilityId, patient, [
      { title: chargeItemTitle("Invoiced"), amount: "60" },
    ]);
    await createDraftInvoice(facilityId, patient.account.id, [item.id]);

    await page.goto(
      `/facility/${facilityId}/billing/account/${patient.account.id}/invoices/create`,
    );
    const suggestions = page.getByRole("listbox", { name: "Suggestions" });

    await test.step("With nothing to bill, the definition picker opens by itself", async () => {
      await expect(page.getByText("No Billable Items Found")).toBeVisible();
      await expect(suggestions).toBeVisible();
    });

    await test.step("Closing the picker leaves nothing to invoice", async () => {
      await page.keyboard.press("Escape");
      await expect(suggestions).toBeHidden();
      await expect(
        page
          .getByRole("combobox")
          .filter({ hasText: "Select charge item definition" }),
      ).toHaveAttribute("aria-expanded", "false");
      await expect(page.getByText(item.title)).toHaveCount(0);
      await expect(page.getByText("No items selected")).toBeVisible();
      await expect(
        page.getByRole("button", { name: /^Create Invoice/ }),
      ).toBeDisabled();
    });
  });

  test("does not offer Create Invoice on an inactive account", async ({
    page,
  }) => {
    const patient = await createBillingPatient(facilityId, "Invoice Inactive");
    const inactive = await createAccount(facilityId, patient.patientId, {
      name: `Inactive Account ${faker.string.alphanumeric(8)}`,
      status: "inactive",
    });

    await test.step("The inactive account page has no Create Invoice", async () => {
      await page.goto(`/facility/${facilityId}/billing/account/${inactive.id}`);
      await expect(
        page.getByText(inactive.name, { exact: true }),
      ).toBeVisible();
      await expect(page.getByRole("tab", { name: "Invoices" })).toBeVisible();
      await expect(
        page.getByRole("link", { name: /^(Create )?Invoice\b/ }),
      ).toHaveCount(0);
    });
  });

  test("creates an invoice from a service request and returns to it", async ({
    page,
  }) => {
    const patient = await createBillingPatient(facilityId, "Invoice SR");
    const encounterId = await createTestEncounter(
      facilityId,
      patient.patientId,
    );
    const [otherItem] = await addDefinitionChargeItems(facilityId, patient, [
      { title: chargeItemTitle("Not of the request"), amount: "40" },
    ]);

    await createServiceRequest(
      page,
      facilityId,
      patient.patientId,
      encounterId,
    );
    const [serviceRequest] = await apiList<{ id: string }>(
      `/api/v1/facility/${facilityId}/service_request/?encounter=${encounterId}`,
    );
    // The activity definition of the request adds its charge items.
    const requestItems = await apiList<ChargeItemRead>(
      `/api/v1/facility/${facilityId}/charge_item/?service_resource_id=${serviceRequest.id}`,
    );
    expect(requestItems.length).toBeGreaterThan(0);
    const requestPath = `/facility/${facilityId}/service_requests/${serviceRequest.id}`;

    await test.step("The sheet lists only the request's billable items", async () => {
      await page.goto(requestPath);
      await page.getByRole("button", { name: /^Create Invoice/ }).click();
      const sheet = page.getByRole("dialog", { name: "Create Invoice" });
      await expect(sheet).toBeVisible();
      for (const item of requestItems) {
        await expect(
          sheet.getByRole("row").filter({ hasText: item.title }),
        ).toHaveCount(1);
      }
      await expect(sheet.getByText(otherItem.title)).toHaveCount(0);
      await expect(
        sheet.getByText(
          requestItems.length === 1
            ? "Selected 1 item."
            : `Selected ${requestItems.length} items.`,
        ),
      ).toBeVisible();
      await expect(sheet.getByText("Invoice Total")).toBeVisible();
      await submitCreateInvoice(
        page,
        facilityId,
        sheet.getByRole("button", { name: /^Create Invoice/ }),
      );
      await expectToast(page, "Invoice Created Successfully");
    });

    await test.step("The invoice offers the way back to the request", async () => {
      await expect(page).toHaveURL(/\/billing\/invoices\/[0-9a-f-]{36}\?/);
      const banner = page
        .getByRole("alert")
        .filter({ hasText: "Invoice Created" });
      await expect(banner).toBeVisible();
      for (const item of requestItems) {
        await expect(
          invoiceLines(page).getByRole("link", { name: item.title }),
        ).toHaveAttribute("href", requestPath);
      }
      await expect(invoiceLines(page).getByText(otherItem.title)).toHaveCount(
        0,
      );
      await banner
        .getByRole("button", { name: /^Back to Service Request/ })
        .click();
      await expect(page).toHaveURL(requestPath);
      // Every item of the request is on the invoice: nothing left to invoice.
      await expect(
        page.getByRole("button", { name: /^\d+ Charge Items?$/ }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: /^Create Invoice/ }),
      ).toHaveCount(0);
    });

    const items = await listChargeItems(facilityId, patient.account.id);
    for (const item of requestItems) {
      expect(items.find(({ id }) => id === item.id)?.status).toBe("billed");
    }
    expect(items.find(({ id }) => id === otherItem.id)?.status).toBe(
      "billable",
    );
  });
});
