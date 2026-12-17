import { faker } from "@faker-js/faker";
import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";
import {
  createChargeItemDefinition,
  createResourceCategory,
  listChargeItems,
  setPrimaryEncounter,
  type SeededDefinition,
} from "tests/helper/billing";
import {
  chargeItemRow,
  expectRowCells,
  gotoAccountTab,
  inr,
  openChargeItemMenu,
  seedPatientAccount,
} from "tests/helper/chargeItems";
import {
  createTestEncounter,
  setEncounterStatus,
} from "tests/helper/encounter";
import { createFacility } from "tests/helper/facilitySeed";
import {
  assignLocationToEncounter,
  createLocation,
} from "tests/helper/locations";
import { expectToast } from "tests/helper/ui";

test.use({ storageState: "tests/.auth/user.json" });

// A facility of its own per test: each test adds a ward and a bed, which in
// the fixture facility would become its newest locations, and bed charge
// categories that the Bed Charge Items picker lists.
let facilityId: string;

test.beforeEach(async ({ request }) => {
  facilityId = (await createFacility(request)).id;
});

interface BedChargeSetup {
  bedCategory: SeededDefinition;
  bedCharge: SeededDefinition;
  otherCategory: SeededDefinition;
}

/**
 * A bed-charge category with one ₹750 definition, and a category of another
 * sub type that the Bed Charge Items picker must not offer.
 */
async function seedBedChargeDefinitions(): Promise<BedChargeSetup> {
  const stamp = faker.string.alphanumeric(8);
  const bedCategory = await createResourceCategory(facilityId, {
    title: `E2E Bed charges ${stamp}`,
    resourceType: "charge_item_definition",
    subType: "charge_item_definition:location:bed_charges",
  });
  const bedCharge = await createChargeItemDefinition(facilityId, {
    title: `E2E Ward bed day ${stamp}`,
    amount: "750",
    category: bedCategory.slug,
  });
  const otherCategory = await createResourceCategory(facilityId, {
    title: `E2E Lab charges ${stamp}`,
    resourceType: "charge_item_definition",
  });
  await createChargeItemDefinition(facilityId, {
    title: `E2E Lab panel ${stamp}`,
    amount: "300",
    category: otherCategory.slug,
  });
  return { bedCategory, bedCharge, otherCategory };
}

/**
 * A patient with an account whose primary encounter stays on a new bed.
 * Returns the bed's name and the bed stay (location association) id.
 */
async function seedAccountWithBedStay(request: APIRequestContext) {
  const { patientId, account } = await seedPatientAccount(
    facilityId,
    "Bed Charges",
  );
  const encounterId = await createTestEncounter(facilityId, patientId, {
    encounterClass: "imp",
  });
  const ward = await createLocation(request, facilityId, { form: "wa" });
  const bed = await createLocation(request, facilityId, {
    form: "bd",
    parent: ward.id,
    name: `E2E Bed ${faker.string.alphanumeric(6)}`,
  });
  const stay = await assignLocationToEncounter(
    request,
    facilityId,
    bed.id,
    encounterId,
  );
  await setPrimaryEncounter(facilityId, account.id, encounterId);
  return { account, encounterId, bed, stayId: stay.id };
}

/** Opens Add Charge Items on the bed stay row of `bedName`. */
async function openAddOnStay(page: Page, bedName: string) {
  const panel = page.getByRole("tabpanel", { name: "Bed Charge Items" });
  const stayRow = panel.getByRole("row").filter({ hasText: bedName });
  await stayRow.getByRole("button", { name: "Add Charge Items" }).click();
  const sheet = page.getByRole("dialog", { name: "Add Charge Items" });
  await expect(sheet).toBeVisible();
  return sheet;
}

test.describe("Bed charge items", () => {
  test("adds a bed charge to a bed stay of the primary encounter", async ({
    page,
    request,
  }) => {
    const { bedCategory, bedCharge, otherCategory } =
      await seedBedChargeDefinitions();
    const { account, bed, stayId } = await seedAccountWithBedStay(request);
    const panel = await gotoAccountTab(
      page,
      facilityId,
      account.id,
      "bed_charge_items",
    );
    const stayRow = panel.getByRole("row").filter({ hasText: bed.name });

    await test.step("The tab lists the bed stay without charges", async () => {
      await expect(stayRow).toBeVisible();
      await expect(stayRow).toContainText("Active");
      await expect(
        panel.getByText("No charge items for this location"),
      ).toBeVisible();
    });

    const sheet = await openAddOnStay(page, bed.name);

    await test.step("Only bed charge categories are offered", async () => {
      await sheet
        .getByRole("combobox")
        .filter({ hasText: "Select Charge Item Definitions" })
        .click();
      await expect(
        page.getByRole("option", { name: bedCategory.title }),
      ).toBeVisible();
      await expect(
        page.getByRole("option", { name: otherCategory.title }),
      ).toHaveCount(0);
      await page.getByRole("option", { name: bedCategory.title }).click();
      await page.getByRole("option", { name: bedCharge.title }).click();
      await expect(chargeItemRow(sheet, bedCharge.title)).toHaveCount(1);
    });

    await test.step("Picking the same definition again adds no second row", async () => {
      await sheet
        .getByRole("combobox")
        .filter({ hasText: "Select Charge Item Definitions" })
        .click();
      await page.getByRole("option", { name: bedCategory.title }).click();
      await page.getByRole("option", { name: bedCharge.title }).click();
      await expect(chargeItemRow(sheet, bedCharge.title)).toHaveCount(1);
    });

    await test.step("Add Items lists the charge under the bed stay", async () => {
      await chargeItemRow(sheet, bedCharge.title)
        .getByRole("spinbutton")
        .fill("2");
      await sheet.getByRole("button", { name: "Add Items" }).click();
      await expectToast(page, "Charge Items added successfully");
      await expect(sheet).toBeHidden();
      await expect(
        panel.getByText("No charge items for this location"),
      ).toBeHidden();
      await expectRowCells(
        panel.getByRole("table"),
        chargeItemRow(panel, bedCharge.title),
        {
          Resource: "Bed Association",
          "Unit Price": inr(750),
          Quantity: "2.00",
          Total: inr(1500),
          Status: "Billable",
        },
      );
    });

    await test.step("The row menu has Edit and the cancel options but no Change Account", async () => {
      const menu = await openChargeItemMenu(
        page,
        chargeItemRow(panel, bedCharge.title),
      );
      await expect(
        menu.getByRole("menuitem", { name: "Edit", exact: true }),
      ).toBeEnabled();
      await expect(
        menu.getByRole("menuitem", { name: /^Mark as/ }),
      ).toHaveCount(3);
      await expect(
        menu.getByRole("menuitem", { name: "Change Account" }),
      ).toHaveCount(0);
      await page.keyboard.press("Escape");
    });

    await test.step("The charge item is saved on the bed stay", async () => {
      const [saved] = await listChargeItems(facilityId, account.id);
      expect(saved.title).toBe(bedCharge.title);
      expect(saved.status).toBe("billable");
      expect(saved.service_resource).toBe("bed_association");
      expect(saved.service_resource_id).toBe(stayId);
    });
  });

  test("explains a missing primary encounter and an encounter without beds", async ({
    page,
  }) => {
    const { patientId, account } = await seedPatientAccount(
      facilityId,
      "Bed Charges",
    );
    const panel = await gotoAccountTab(
      page,
      facilityId,
      account.id,
      "bed_charge_items",
    );

    await test.step("Without a primary encounter the tab says one is needed", async () => {
      await expect(panel.getByText("No encounter associated")).toBeVisible();
      await expect(
        panel.getByText(
          "An encounter must be associated to view bed charge items",
        ),
      ).toBeVisible();
    });

    await test.step("An encounter without beds shows no locations", async () => {
      const encounterId = await createTestEncounter(facilityId, patientId);
      await setPrimaryEncounter(facilityId, account.id, encounterId);
      await page.reload();
      await expect(
        panel.getByText("No locations", { exact: true }),
      ).toBeVisible();
      await expect(
        panel.getByText("No location history found for this encounter"),
      ).toBeVisible();
      await expect(
        panel.getByRole("button", { name: "Add Charge Items" }),
      ).toHaveCount(0);
    });
  });

  test("refuses bed charges once the encounter is completed", async ({
    page,
    request,
  }) => {
    const { bedCategory, bedCharge } = await seedBedChargeDefinitions();
    const { account, encounterId, bed } = await seedAccountWithBedStay(request);
    await setEncounterStatus(encounterId, "completed");
    const panel = await gotoAccountTab(
      page,
      facilityId,
      account.id,
      "bed_charge_items",
    );
    await expect(
      panel.getByRole("row").filter({ hasText: bed.name }),
    ).toBeVisible();

    await test.step("Add a bed charge to the stay", async () => {
      const sheet = await openAddOnStay(page, bed.name);
      await sheet
        .getByRole("combobox")
        .filter({ hasText: "Select Charge Item Definitions" })
        .click();
      await page.getByRole("option", { name: bedCategory.title }).click();
      await page.getByRole("option", { name: bedCharge.title }).click();
      await sheet.getByRole("button", { name: "Add Items" }).click();
      await expectToast(page, "Invalid service resource");
      await expect(sheet).toBeVisible();
    });

    await test.step("No charge item is added", async () => {
      expect(await listChargeItems(facilityId, account.id)).toHaveLength(0);
    });
  });
});
