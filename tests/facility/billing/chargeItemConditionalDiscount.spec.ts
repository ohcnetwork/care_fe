import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import {
  createChargeItemDefinition,
  createResourceCategory,
  listChargeItems,
  type PriceComponent,
  type SeededDefinition,
} from "tests/helper/billing";
import {
  createBillingSettingsFacility,
  DISCOUNT_SYSTEM,
  getBillingSettings,
  setDiscountSettings,
} from "tests/helper/billingSettings";
import {
  chargeItemRow,
  expectRowCells,
  gotoAccountTab,
  inr,
  seedPatientAccount,
} from "tests/helper/chargeItems";
import { createTestEncounter } from "tests/helper/encounter";
import { createRoleUser, newSignedInPage } from "tests/helper/roleUser";

// The discount configuration is facility-wide, so the test sets it on a
// facility of its own, with a Staff user of its own there.

/** A 10% discount that applies only to an Inpatient encounter. */
const INPATIENT_DISCOUNT = {
  monetary_component_type: "discount",
  factor: "10",
  code: {
    system: DISCOUNT_SYSTEM,
    code: "student",
    display: "Student Discount",
  },
  // "Use facility global value" off: the definition's own 10%.
  global_component: false,
  conditions: [
    { metric: "encounter_class", operation: "equality", value: "imp" },
  ],
} as PriceComponent;

/** Adds `definition` to the encounter with the Charge Item form. */
async function addWithChargeItemForm(
  page: Page,
  facilityId: string,
  patientId: string,
  encounterId: string,
  category: SeededDefinition,
  definition: SeededDefinition,
) {
  await page.goto(
    `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/questionnaire/charge_item`,
  );
  await page
    .getByRole("combobox")
    .filter({ hasText: "Select charge item definition" })
    .click();
  await page.getByRole("option", { name: category.title }).click();
  await page.getByRole("option", { name: definition.title }).click();
  await expect(
    page.getByRole("row").filter({ hasText: definition.title }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Save Changes" }).click();
  await expect(page.getByText("Questionnaire submitted")).toBeVisible();
}

test("a discount conditioned on the Inpatient encounter class applies only to inpatients", async ({
  browser,
  request,
}) => {
  const stamp = faker.string.alphanumeric(8);
  const facilityId = await createBillingSettingsFacility(request);
  await setDiscountSettings(facilityId, {
    configuration: { max_applicable: 1, applicability_order: "total_desc" },
  });
  expect(
    (await getBillingSettings(facilityId)).discount_configuration,
  ).toMatchObject({ max_applicable: 1 });
  const category = await createResourceCategory(facilityId, {
    title: `E2E Ward charges ${stamp}`,
    resourceType: "charge_item_definition",
  });
  const definition = await createChargeItemDefinition(facilityId, {
    title: `E2E Ward procedure ${stamp}`,
    category: category.slug,
    priceComponents: [
      { monetary_component_type: "base", amount: "500" },
      INPATIENT_DISCOUNT,
    ],
  });
  const [inpatient, outpatient, staff] = await Promise.all([
    seedPatientAccount(facilityId, "Inpatient Discount"),
    seedPatientAccount(facilityId, "Outpatient Discount"),
    createRoleUser({ role: "Staff", facilityId }),
  ]);
  // One at a time: the first encounter of a new facility sets up its
  // identifiers, and two at once fail.
  const inpatientEncounter = await createTestEncounter(
    facilityId,
    inpatient.patientId,
    { encounterClass: "imp" },
  );
  const outpatientEncounter = await createTestEncounter(
    facilityId,
    outpatient.patientId,
    { encounterClass: "amb" },
  );

  const { context, page } = await newSignedInPage(browser, staff);
  try {
    for (const { label, patient, encounterId, total } of [
      {
        label: "Inpatient",
        patient: inpatient,
        encounterId: inpatientEncounter,
        total: 450,
      },
      {
        label: "Ambulatory",
        patient: outpatient,
        encounterId: outpatientEncounter,
        total: 500,
      },
    ]) {
      await test.step(`On an ${label} encounter the account shows ${inr(total)}`, async () => {
        await addWithChargeItemForm(
          page,
          facilityId,
          patient.patientId,
          encounterId,
          category,
          definition,
        );
        const panel = await gotoAccountTab(
          page,
          facilityId,
          patient.account.id,
          "charge_items",
        );
        await expectRowCells(
          panel.getByRole("table"),
          chargeItemRow(panel, definition.title),
          { "Unit Price": inr(500), Total: inr(total), Status: "Billable" },
        );
        const [item] = await listChargeItems(facilityId, patient.account.id);
        expect(Number(item.total_price)).toBe(total);
      });
    }
  } finally {
    await context.close();
  }
});
