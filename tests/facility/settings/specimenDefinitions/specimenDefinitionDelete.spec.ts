import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import {
  DELETED_STATUS,
  STATUS_OPTIONS,
  typeCollectedOptions,
} from "tests/facility/settings/specimenDefinitions/specimenDefinitionConstants";
import { searchRequirementPicker } from "tests/helper/definitionRequirements";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import {
  createSpecimenDefinition,
  getSpecimenDefinition,
} from "./specimenDefinitionSeed";

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Specimen Definitions Delete", () => {
  let facilityId: string;
  // Faker data - generated fresh for each test
  let definitionTitle: string;
  let definitionDescription: string;
  let definitionSlug: string;
  let status: string;
  let typeCollected: string;

  test.beforeEach(async ({ page }) => {
    facilityId = getFacilityId();
    definitionTitle = `${faker.company.name()} ${faker.string.alphanumeric(6)}`;
    definitionDescription = faker.lorem.sentence();
    const randomHex = faker.string
      .hexadecimal({ length: 5, prefix: "" })
      .toLowerCase();
    definitionSlug = `${faker.science.chemicalElement().symbol.toLowerCase()}-${randomHex}`;
    status = faker.helpers.arrayElement(STATUS_OPTIONS);
    typeCollected = faker.helpers.arrayElement(typeCollectedOptions);

    const targetUrl = `/facility/${facilityId}/settings/specimen_definitions`;
    await page.goto(targetUrl);
  });

  test("should be able to delete specimen definition", async ({ page }) => {
    await page.getByRole("link", { name: "Add Definition" }).click();

    await page.getByRole("textbox", { name: "Title *" }).fill(definitionTitle);
    await page.getByRole("textbox", { name: "Slug *" }).fill(definitionSlug);
    await page
      .getByRole("textbox", { name: "Description *" })
      .fill(definitionDescription);
    await page.getByRole("combobox", { name: "Status *" }).click();
    await page.getByRole("option", { name: status }).click();

    await page.getByRole("combobox", { name: "Type Collected *" }).click();
    await page.getByRole("option", { name: typeCollected }).click();

    await page.getByRole("button", { name: /save/i }).click();

    // Apply status filter before searching
    await page.getByRole("button", { name: /^Status/ }).click();
    await page
      .getByRole("menuitemradio", { name: status.toLowerCase() })
      .click();

    // Search for the newly created definition
    await page
      .getByRole("textbox", { name: "Search definitions" })
      .fill(definitionTitle);

    await page
      .getByRole("row")
      .filter({
        has: page.getByRole("cell", { name: definitionTitle, exact: true }),
      })
      .getByRole("link", { name: /view/i })
      .click();

    // Click Delete button
    await page.getByRole("button", { name: /delete/i }).click();

    // The dialog asks first and names the definition
    const dialog = page.getByRole("alertdialog");
    await expect(
      dialog.getByRole("heading", { name: "Are you sure?" }),
    ).toBeVisible();
    await expect(dialog.getByText("Warning", { exact: true })).toBeVisible();
    await expect(
      dialog.getByText(`Are you sure you want to delete ${definitionTitle}?`),
    ).toBeVisible();

    // Confirm deletion in the dialog
    await dialog.getByRole("button", { name: "Confirm" }).click();
    await expectToast(page, "Specimen definition retired successfully");
    await expect(page).toHaveURL(
      new RegExp(
        `/facility/${facilityId}/settings/specimen_definitions(\\?|$)`,
      ),
    );

    // Wait for table to be loaded
    const tableBody = page.locator('[data-slot="table-body"]');
    await expect(tableBody).toBeVisible();

    // Filter by retired status
    await page.getByRole("button", { name: /^Status/ }).click();
    await page
      .getByRole("menuitemradio", { name: DELETED_STATUS, exact: true })
      .click();

    // Wait for filter to apply
    await expect(page).toHaveURL(/status=retired/);

    // Search for the deleted definition
    await page
      .getByRole("textbox", { name: "Search definitions" })
      .fill(definitionTitle);
    await page
      .getByRole("row")
      .filter({
        has: page.getByRole("cell", { name: definitionTitle, exact: true }),
      })
      .getByRole("link", { name: /view/i })
      .click();

    // Verify the definition exists with retired status
    await expect(page.getByText(definitionTitle)).toBeVisible();
    await expect(page.getByText(DELETED_STATUS, { exact: true })).toBeVisible();
  });

  test("a retired definition loses Delete and leaves the activity definition picker until it is made Active again", async ({
    page,
  }) => {
    const seeded = await createSpecimenDefinition(facilityId);
    const listPath = `/facility/${facilityId}/settings/specimen_definitions`;

    await test.step("While Active, the activity definition picker offers it", async () => {
      const option = await searchRequirementPicker(
        page,
        facilityId,
        "specimen",
        seeded.title,
      );
      await expect(option).toBeVisible();
    });

    await test.step("Retire it from its page", async () => {
      await page.goto(`${listPath}/${seeded.slug}`);
      await expect(
        page.getByRole("heading", { name: seeded.title, level: 1 }),
      ).toBeVisible();
      await page.getByRole("button", { name: "Delete" }).click();
      await page
        .getByRole("alertdialog")
        .getByRole("button", { name: "Confirm" })
        .click();
      await expectToast(page, "Specimen definition retired successfully");
      expect(
        (await getSpecimenDefinition(facilityId, seeded.slug)).status,
      ).toBe("retired");
    });

    await test.step("The retired definition's page has no Delete button", async () => {
      await page.goto(`${listPath}/${seeded.slug}`);
      await expect(
        page.getByRole("heading", { name: seeded.title, level: 1 }),
      ).toBeVisible();
      await expect(
        page.getByText(DELETED_STATUS, { exact: true }),
      ).toBeVisible();
      await expect(page.getByRole("button", { name: "Edit" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Delete" })).toHaveCount(0);
    });

    await test.step("The activity definition picker no longer offers it", async () => {
      const option = await searchRequirementPicker(
        page,
        facilityId,
        "specimen",
        seeded.title,
      );
      await expect(option).toHaveCount(0);
      await expect(page.getByText("No results found")).toBeVisible();
    });

    await test.step("Reactivate: Retired filter, Edit, Status Active, Save", async () => {
      await page.goto(listPath);
      await page.getByRole("button", { name: /^Status/ }).click();
      await page
        .getByRole("menuitemradio", { name: DELETED_STATUS, exact: true })
        .click();
      await expect(page).toHaveURL(/status=retired/);
      await page
        .getByRole("textbox", { name: "Search definitions" })
        .fill(seeded.title);
      const row = page.getByRole("row").filter({ hasText: seeded.title });
      await expect(row).toHaveCount(1);
      await row.getByRole("link", { name: "Edit" }).click();
      await expect(page.getByRole("textbox", { name: "Title *" })).toHaveValue(
        seeded.title,
      );
      await page.getByRole("combobox", { name: "Status *" }).click();
      await page.getByRole("option", { name: "Active", exact: true }).click();
      await page.getByRole("button", { name: /save/i }).click();
      await expectToast(page, "Specimen Definition updated");
      await expect(page).toHaveURL(`${listPath}/${seeded.slug}`);
      await expect(page.getByText("Active", { exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "Delete" })).toBeVisible();
    });

    await test.step("Once Active, the picker offers it again", async () => {
      const option = await searchRequirementPicker(
        page,
        facilityId,
        "specimen",
        seeded.title,
      );
      await expect(option).toBeVisible();
    });
  });
});
