import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import {
  createChargeItemDefinition,
  createResourceCategory,
  setPrimaryEncounter,
} from "tests/helper/billing";
import { gotoAccountTab, seedPatientAccount } from "tests/helper/chargeItems";
import { createTestEncounter } from "tests/helper/encounter";
import {
  assignLocationToEncounter,
  createLocation,
} from "tests/helper/locations";
import { expectToast } from "tests/helper/ui";
import { expectedSlug } from "tests/helper/utils";
import { getFacilityId } from "tests/support/facilityId";

import { getResourceCategory } from "./chargeItemDefinition";

test.use({ storageState: "tests/.auth/facilityAdmin.json" });

const facilityId = getFacilityId();

test("a category with the bed_charges sub type is offered on an account's bed stays, an Other one is not", async ({
  page,
  request,
}) => {
  const token = faker.string.alphanumeric(8);
  const title = `E2E Bed charges ${token}`;
  const slug = `f-${facilityId}-${expectedSlug(title)}`;
  const sheet = page
    .getByRole("dialog")
    .filter({ has: page.getByRole("heading", { name: "Create Category" }) });

  await test.step("Add Category with the Location > bed_charges sub type", async () => {
    await page.goto(`/facility/${facilityId}/settings/charge_item_definitions`);
    await page.getByRole("button", { name: "Add Category" }).click();
    await sheet.getByRole("textbox", { name: "Name" }).fill(title);
    await expect(sheet.getByRole("textbox", { name: "Slug" })).toHaveValue(
      expectedSlug(title),
    );
    const subType = sheet.getByRole("combobox");
    await expect(subType).toHaveText("Other");
    await subType.click();
    await page.getByRole("button", { name: "Location", exact: true }).click();
    await page
      .getByRole("option", { name: "bed_charges", exact: true })
      .click();
    await expect(subType).toHaveText("Location > bed_charges");
    await sheet.getByRole("button", { name: "Create Category" }).click();
    await expectToast(page, "Category created successfully");
    expect(
      (await getResourceCategory(facilityId, slug)) as unknown as {
        resource_sub_type: string;
      },
    ).toMatchObject({
      resource_sub_type: "charge_item_definition:location:bed_charges",
    });
  });

  // A definition in it, and a category left as Other with one of its own.
  const bedCharge = await createChargeItemDefinition(facilityId, {
    title: `E2E Bed day ${token}`,
    amount: "750",
    category: slug,
  });
  const otherCategory = await createResourceCategory(facilityId, {
    title: `E2E Other charges ${token}`,
    resourceType: "charge_item_definition",
  });
  await createChargeItemDefinition(facilityId, {
    title: `E2E Other charge ${token}`,
    amount: "300",
    category: otherCategory.slug,
  });

  // An account whose primary encounter stays on a bed.
  const { patientId, account } = await seedPatientAccount(
    facilityId,
    "Bed Category",
  );
  const encounterId = await createTestEncounter(facilityId, patientId, {
    encounterClass: "imp",
  });
  const ward = await createLocation(request, facilityId, { form: "wa" });
  const bed = await createLocation(request, facilityId, {
    form: "bd",
    parent: ward.id,
    name: `E2E Bed ${token}`,
  });
  await assignLocationToEncounter(request, facilityId, bed.id, encounterId);
  await setPrimaryEncounter(facilityId, account.id, encounterId);

  await test.step("The bed stay's Add Charge Items offers the new category only", async () => {
    const panel = await gotoAccountTab(
      page,
      facilityId,
      account.id,
      "bed_charge_items",
    );
    await panel
      .getByRole("row")
      .filter({ hasText: bed.name })
      .getByRole("button", { name: "Add Charge Items" })
      .click();
    const addSheet = page.getByRole("dialog", { name: "Add Charge Items" });
    await expect(addSheet).toBeVisible();
    await addSheet
      .getByRole("combobox")
      .filter({ hasText: "Select Charge Item Definitions" })
      .click();
    await expect(page.getByRole("option", { name: title })).toBeVisible();
    await expect(
      page.getByRole("option", { name: otherCategory.title }),
    ).toHaveCount(0);
    await page.getByRole("option", { name: title }).click();
    await expect(
      page.getByRole("option", { name: bedCharge.title }),
    ).toBeVisible();
  });
});
