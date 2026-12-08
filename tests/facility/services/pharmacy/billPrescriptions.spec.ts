import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import { apiRequest } from "tests/helper/api";
import { createAccount, getInvoice } from "tests/helper/billing";
import { prescribeViaApi } from "tests/helper/medication";
import { listOrderDispenses } from "tests/helper/pharmacy";
import { expectToast } from "tests/helper/ui";

import {
  createPharmacyPatient,
  dispenseStatusOf,
  getPrescriber,
  openAccountsOf,
  orderStatusBadge,
  type PharmacyPatient,
  pickProduct,
  prescribe,
  prescriptionStatus,
  retryLockedBillingWrites,
  seedMedicine,
  stockOf,
} from "./pharmacySetup";

test.use({ storageState: "tests/.auth/user.json" });

function billPath(patient: PharmacyPatient, prescriptionIds: string[]) {
  return `${patient.pharmacyPath}/medication_requests/patient/${patient.id}/bill/prescriptions/${prescriptionIds.join(",")}`;
}

async function openBill(
  page: Page,
  patient: PharmacyPatient,
  prescriptionIds: string[],
) {
  await page.goto(billPath(patient, prescriptionIds));
  await expect(
    page.getByRole("heading", { name: "Bill Medications" }),
  ).toBeVisible();
}

/** A new patient with an account, so billing issues an invoice. */
async function patientWithAccount() {
  const patient = await createPharmacyPatient();
  await createAccount(patient.facilityId, patient.id, {
    name: `E2E Pharmacy account ${faker.string.alphanumeric(8)}`,
  });
  return patient;
}

/** The Mark Complete checkbox of the (only) prescription on the bill. */
function markComplete(page: Page) {
  return page
    .getByText("Mark Complete", { exact: true })
    .locator("..")
    .getByRole("checkbox");
}

const monetary = (page: Page, amount: string) =>
  page.locator(`[data-slot="monetary-value"][data-amount="${amount}"]`);

/** Bills the page and waits for the dispense order it opens. Returns its id. */
async function billSelected(page: Page, patient: PharmacyPatient) {
  await page.getByRole("button", { name: /^Bill Selected/ }).click();
  await expectToast(page, "Medications billed successfully");
  await page.waitForURL(
    new RegExp(
      `/locations/${patient.pharmacy.id}/medication_dispense/order/[0-9a-f-]{36}`,
    ),
  );
  await expect(orderStatusBadge(page)).toHaveText("Status: In Progress");
  return new URL(page.url()).pathname.split("/").at(-1)!;
}

test.describe("Bill and dispense prescribed medicines", () => {
  // Bill Selected issues an invoice on the fixture facility, whose numbering
  // other specs lock while they bill.
  test.beforeEach(async ({ page }) => {
    await retryLockedBillingWrites(page);
  });

  test("bills a prescription, completes it and lowers the stock", async ({
    page,
  }) => {
    const patient = await patientWithAccount();
    const medicine = await seedMedicine();
    const prescriber = await getPrescriber();
    const order = await prescribe(patient, medicine, {
      frequency: "QD",
      bounds: { bounds_duration: { value: "4", unit: "d" } },
      prescription: { note: "Bring the old strip" },
    });

    await test.step("The bill takes the lot and quantity from the dosage", async () => {
      await openBill(page, patient, [order.prescriptionId]);
      await expect(
        page.getByText(`Prescribed by ${prescriber.name}`),
      ).toBeVisible();
      await expect(page.getByText("Note: Bring the old strip")).toBeVisible();
      await expect(
        page.getByText(medicine.productKnowledge.name, { exact: true }),
      ).toBeVisible();
      await expect(page.getByTitle(medicine.lotNumber)).toBeVisible();
      await expect(page.getByRole("spinbutton")).toHaveValue("4");
      await expect(page.getByRole("spinbutton")).toHaveAttribute(
        "max",
        /^10(\.0+)?$/,
      );
      await expect(markComplete(page)).toBeChecked();
      await expect(page.getByRole("switch")).toBeChecked();
      // 4 tablets at 10
      await expect(monetary(page, "40.00").last()).toBeVisible();
    });

    await test.step("Bill Selected opens the In Progress order", async () => {
      const dispenseOrderId = await billSelected(page, patient);
      await expect(
        page.getByRole("dialog", { name: "Collect Payment" }),
      ).toBeVisible();
      const [dispense] = await listOrderDispenses(
        dispenseOrderId,
        patient.pharmacy.id,
      );
      expect(Number(dispense.quantity)).toBe(4);
      const invoice = await getInvoice(
        patient.facilityId,
        dispense.charge_item!.paid_invoice!.id,
      );
      expect(invoice.status).toBe("issued");
      expect(Number(invoice.total_gross)).toBe(40);
    });

    await test.step("The prescription is completed and the stock falls by 4", async () => {
      expect(await stockOf(medicine)).toBe(6);
      expect(await prescriptionStatus(patient, order.prescriptionId)).toBe(
        "completed",
      );
      expect(await dispenseStatusOf(patient, order.id)).toBe("complete");
    });
  });

  test("All Given off leaves the medicine partially dispensed and the prescription active", async ({
    page,
  }) => {
    const patient = await patientWithAccount();
    const medicine = await seedMedicine();
    const order = await prescribe(patient, medicine, {
      frequency: "QD",
      bounds: { bounds_duration: { value: "4", unit: "d" } },
    });

    await openBill(page, patient, [order.prescriptionId]);
    await page.getByRole("spinbutton").fill("2");
    await markComplete(page).uncheck();
    await page.getByRole("switch").uncheck();
    await billSelected(page, patient);

    expect(await stockOf(medicine)).toBe(8);
    expect(await prescriptionStatus(patient, order.prescriptionId)).toBe(
      "active",
    );
    expect(await dispenseStatusOf(patient, order.id)).toBe("partial");

    await test.step("The preview shows Partial", async () => {
      await page.goto(
        `${patient.pharmacyPath}/medication_requests/patient/${patient.id}/prescriptions/${order.prescriptionId}`,
      );
      await expect(page.getByText("Partial", { exact: true })).toBeVisible();
      await expect(
        page.getByRole("link", { name: /^Start Billing/ }),
      ).toBeVisible();
    });

    await test.step("The next bill offers the rest of the medicine", async () => {
      await openBill(page, patient, [order.prescriptionId]);
      await expect(page.getByText("Partially Dispensed")).toBeVisible();
      await expect(page.getByRole("spinbutton")).toBeVisible();
      await expect(
        page.getByText("Fully dispensed in this prescription"),
      ).toBeHidden();
    });
  });

  test("a fully dispensed medicine is not offered again", async ({ page }) => {
    const patient = await patientWithAccount();
    const medicine = await seedMedicine();
    const order = await prescribe(patient, medicine);

    await openBill(page, patient, [order.prescriptionId]);
    // Keep the prescription active, but give all of the medicine
    await markComplete(page).uncheck();
    await billSelected(page, patient);
    expect(await prescriptionStatus(patient, order.prescriptionId)).toBe(
      "active",
    );

    await openBill(page, patient, [order.prescriptionId]);
    await expect(
      page.getByText("Fully dispensed in this prescription"),
    ).toBeVisible();
    await expect(page.getByRole("spinbutton")).toHaveCount(0);
    await page.getByRole("button", { name: /^Bill Selected/ }).click();
    await expectToast(page, "At least one medication must be selected");
    await expect(page).toHaveURL(/\/bill\/prescriptions\//);
    expect(await stockOf(medicine)).toBe(9);
  });

  test("a quantity above the stock shows Insufficient stock and is not billed", async ({
    page,
  }) => {
    const patient = await patientWithAccount();
    const medicine = await seedMedicine({ quantity: 2 });
    const order = await prescribe(patient, medicine);

    await openBill(page, patient, [order.prescriptionId]);
    const quantity = page.getByRole("spinbutton");
    await expect(quantity).toHaveAttribute("max", /^2(\.0+)?$/);
    await quantity.fill("3");
    await expect(page.getByText("Insufficient stock")).toBeVisible();
    await quantity.fill("0");
    await expect(
      page.getByText("Quantity must be greater than 0"),
    ).toBeVisible();
    await quantity.fill("3");

    await page.getByRole("button", { name: /^Bill Selected/ }).click();
    await expect(page.getByText("Insufficient stock")).toBeVisible();
    await expect(page).toHaveURL(/\/bill\/prescriptions\//);
    expect(await stockOf(medicine)).toBe(2);
    // Never dispensed
    expect(await dispenseStatusOf(patient, order.id)).toBeNull();
  });

  test("a medicine with no stock or no product cannot be billed", async ({
    page,
  }) => {
    const patient = await patientWithAccount();
    const facility = patient.facilityId;
    const stamp = faker.string.alphanumeric(8);
    // A medicine the Pharmacy has never stocked
    const unstocked = await apiRequest<{ id: string; name: string }>(
      "POST",
      `/api/v1/product_knowledge/`,
      {
        status: "active",
        product_type: "medication",
        name: `E2E Unstocked ${stamp}`,
        slug_value: `e2e-unstocked-${stamp.toLowerCase()}`,
        facility,
        base_unit: {
          system: "http://unitsofmeasure.org",
          code: "{tbl}",
          display: "tablets",
        },
        names: [],
        storage_guidelines: [],
        definitional: null,
      },
    );
    const unstockedOrder = await prescribe(patient, {
      productKnowledge: unstocked,
    });
    // A coded medicine with no product
    const codedOrder = await prescribeViaApi({
      patientId: patient.id,
      encounterId: patient.encounterId,
      medication: { code: "322236009", display: "Paracetamol 500 mg tablet" },
      requester: (await getPrescriber()).id,
    });

    await openBill(page, patient, [
      unstockedOrder.prescriptionId,
      codedOrder.prescriptionId,
    ]);
    await expect(page.getByText("No Stock", { exact: true })).toBeVisible();
    await expect(
      page.getByText("Product not available. Please select a substitute."),
    ).toBeVisible();
    await expect(page.getByText("No product linked")).toBeVisible();
    await expect(page.getByRole("spinbutton")).toHaveCount(0);

    await page.getByRole("button", { name: /^Bill Selected/ }).click();
    // Each medicine shows why it can't be billed
    await expect(
      page.getByText("Select a product or substitute the medication"),
    ).toHaveCount(1);
    await expect(page.getByText("At least one lot is required")).toHaveCount(1);
    await expect(page).toHaveURL(/\/bill\/prescriptions\//);
    expect(await dispenseStatusOf(patient, unstockedOrder.id)).toBeNull();
  });

  test("substitutes another product for a prescribed medicine", async ({
    page,
  }) => {
    const patient = await patientWithAccount();
    const prescribed = await seedMedicine();
    const substitute = await seedMedicine();
    const order = await prescribe(patient, prescribed);

    await openBill(page, patient, [order.prescriptionId]);
    await expect(page.getByTitle(prescribed.lotNumber)).toBeVisible();

    await test.step("Choose the substitute", async () => {
      await page.getByRole("button", { name: "Sub.", exact: true }).click();
      const sheet = page.getByRole("dialog", { name: "Substitute Medication" });
      await pickProduct(
        page,
        sheet.getByRole("combobox").filter({
          hasText: "Search Substitute Medications",
        }),
        substitute.productKnowledge.name,
      );
      const type = sheet.getByRole("combobox", { name: /^Substitution Type/ });
      const reason = sheet.getByRole("combobox", {
        name: /^Substitution Reason/,
      });
      await expect(type).toHaveText("Equivalent");
      await expect(reason).toHaveText("Out of Stock");
      await type.click();
      await page.getByRole("option", { name: /^Generic Composition/ }).click();
      await expect(type).toHaveText("Generic Composition");
      await sheet.getByRole("button", { name: /^Save/ }).click();
      await expect(sheet).toBeHidden();
    });

    await test.step("The bill takes a lot of the substitute", async () => {
      await expect(
        page.getByText("Substituted", { exact: true }),
      ).toBeVisible();
      await expect(page.getByTitle(substitute.lotNumber)).toBeVisible();
      await expect(page.getByTitle(prescribed.lotNumber)).toHaveCount(0);
    });

    await test.step("The order dispenses the substitute", async () => {
      const dispenseOrderId = await billSelected(page, patient);
      const [dispense] = await listOrderDispenses(
        dispenseOrderId,
        patient.pharmacy.id,
      );
      const detail = await apiRequest<{
        substitution?: {
          was_substituted: boolean;
          substitution_type: string;
          reason: string;
        } | null;
        item: { product: { product_knowledge: { id: string } } };
      }>("GET", `/api/v1/medication/dispense/${dispense.id}/`);
      expect(detail.item.product.product_knowledge.id).toBe(
        substitute.productKnowledge.id,
      );
      expect(detail.substitution).toMatchObject({
        was_substituted: true,
        substitution_type: "G",
        reason: "OS",
      });
      expect(await stockOf(substitute)).toBe(9);
      expect(await stockOf(prescribed)).toBe(10);

      await page.keyboard.press("Escape");
      await expect(
        page.getByText(substitute.productKnowledge.name, { exact: true }),
      ).toBeVisible();
      await page.getByRole("button", { name: "Dispense Details" }).click();
      await expect(
        page.getByText("Substituted", { exact: true }),
      ).toBeVisible();
    });
  });

  test("a patient without an account is warned, and billing creates the account", async ({
    page,
  }) => {
    const patient = await createPharmacyPatient();
    const medicine = await seedMedicine();
    const order = await prescribe(patient, medicine);
    expect(await openAccountsOf(patient)).toHaveLength(0);

    await page.goto(billPath(patient, [order.prescriptionId]));
    const warning = page.getByRole("alertdialog", {
      name: "No active account found",
    });
    await expect(
      warning.getByText(
        "This patient does not have an active billing account. Proceeding with this action will create a new billing account for the patient.",
      ),
    ).toBeVisible();
    await expect(
      warning.getByRole("button", { name: /Go to Accounts/ }),
    ).toBeVisible();
    await warning.getByRole("button", { name: /Create Account/ }).click();
    await expect(warning).toBeHidden();

    const dispenseOrderId = await billSelected(page, patient);
    await expect(
      page.getByRole("dialog", { name: "Collect Payment" }),
    ).toBeVisible();
    const accounts = await openAccountsOf(patient);
    expect(accounts).toHaveLength(1);
    const [dispense] = await listOrderDispenses(
      dispenseOrderId,
      patient.pharmacy.id,
    );
    expect(dispense.charge_item?.paid_invoice?.status).toBe("issued");
  });

  // Billing moves the new order to In Progress, but whether its dispenses
  // follow depends on which request returns first: expected In Progress
  // dispenses (the hook cascades in-flight dispenses to in_progress); actual
  // they often stay Preparation, because the auto-advance effect runs as soon
  // as the order loads, before the dispense list
  // (src/pages/Facility/services/pharmacy/DispenseOrderView.tsx:293-305).
  test.fixme("billing moves the new order's dispenses to In Progress", async ({
    page,
  }) => {
    const patient = await patientWithAccount();
    const medicine = await seedMedicine();
    const order = await prescribe(patient, medicine);

    await openBill(page, patient, [order.prescriptionId]);
    const dispenseOrderId = await billSelected(page, patient);
    await expect
      .poll(async () =>
        (await listOrderDispenses(dispenseOrderId, patient.pharmacy.id)).map(
          ({ status }) => status,
        ),
      )
      .toEqual(["in_progress"]);
  });
});
