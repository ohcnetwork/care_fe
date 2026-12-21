import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import {
  INT_MAX,
  MIN_SLUG_LENGTH,
  STATUS_OPTIONS,
  capOptions,
  collectionOptions,
  preferenceOptions,
  preparationOptions,
  typeCollectedOptions,
} from "tests/facility/settings/specimenDefinitions/specimenDefinitionConstants";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import {
  createSpecimenDefinition,
  getSpecimenDefinition,
} from "./specimenDefinitionSeed";

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Specimen Definitions Edit", () => {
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
      .hexadecimal({ length: MIN_SLUG_LENGTH, prefix: "" })
      .toLowerCase();
    definitionSlug = `${faker.science.chemicalElement().symbol.toLowerCase()}-${randomHex}`;
    status = faker.helpers.arrayElement(STATUS_OPTIONS);
    typeCollected = faker.helpers.arrayElement(typeCollectedOptions);

    const targetUrl = `/facility/${facilityId}/settings/specimen_definitions`;
    await page.goto(targetUrl);
  });

  test("edit specimen definition and verify changes", async ({ page }) => {
    // Create a specimen definition with only required fields to edit it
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
    // The closing list returns focus to its trigger; text typed before
    // that lands in the trigger instead of the next field.
    await expect(
      page.getByRole("combobox", { name: "Type Collected *" }),
    ).toBeFocused();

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
      .getByRole("link", { name: /edit/i })
      .click();

    // Edit all fields
    await page
      .getByRole("textbox", { name: "Title *" })
      .fill(`${definitionTitle}-edited`);
    await page.getByRole("textbox", { name: "Slug *" }).fill(definitionSlug);
    await page
      .getByRole("textbox", { name: "Description *" })
      .fill(`${definitionDescription}-edited`);
    await page.getByRole("combobox", { name: "Status *" }).click();
    await page.getByRole("option", { name: status }).click();

    await page.getByRole("combobox", { name: "Type Collected *" }).click();
    await page.getByRole("option", { name: typeCollected }).click();
    // The closing list returns focus to its trigger; text typed before
    // that lands in the trigger instead of the next field.
    await expect(
      page.getByRole("combobox", { name: "Type Collected *" }),
    ).toBeFocused();

    const derivedFromURI = faker.internet.url();
    await page
      .getByRole("textbox", { name: "Derived From URI" })
      .fill(derivedFromURI);

    const collectionOption = faker.helpers.arrayElement(collectionOptions);
    await page
      .getByRole("combobox", { name: "Collection", exact: true })
      .click();
    await page.getByRole("option", { name: collectionOption }).click();

    const preparationOption = faker.helpers.arrayElement(preparationOptions);
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await page.getByRole("combobox", { name: "Patient Preparation" }).click();
    await page.getByRole("option", { name: preparationOption }).click();

    const isDerived = faker.datatype.boolean();
    if (isDerived) {
      await page.getByRole("switch", { name: "Is Derived" }).click();
    }

    const isSingleUse = faker.datatype.boolean();
    if (isSingleUse) {
      await page.getByRole("switch", { name: "Single Use" }).click();
    }

    await page.getByRole("combobox", { name: "Preference" }).click();
    const preferenceOption = faker.helpers.arrayElement(preferenceOptions);
    await page.getByRole("option", { name: preferenceOption }).click();
    await expect(
      page.getByRole("combobox", { name: "Preference" }),
    ).toBeFocused();

    const retentionTime = faker.number.int(INT_MAX);
    await page
      .getByPlaceholder("Enter Retention Time", { exact: true })
      .fill(retentionTime.toString());
    // Pick the unit to commit the quantity and close the suggestions.
    await page
      .getByRole("option", { name: `${retentionTime} hours`, exact: true })
      .click();

    const requirement = faker.lorem.sentence();
    await page.getByRole("textbox", { name: "Requirement" }).fill(requirement);

    const containerDescription = faker.lorem.sentence();
    await page
      .getByRole("textbox", { name: "Description", exact: true })
      .fill(containerDescription);

    const capOption = faker.helpers.arrayElement(capOptions);
    // Exact: the Capacity quantity input below is a combobox too.
    await page.getByRole("combobox", { name: "Cap", exact: true }).click();
    await page.getByRole("option", { name: capOption }).click();
    // Closing the Cap list returns focus to its trigger. Wait for that, or
    // it lands after the Capacity input below and closes its suggestions.
    await expect(page.getByRole("option", { name: capOption })).toHaveCount(0);
    await expect(
      page.getByRole("combobox", { name: "Cap", exact: true }),
    ).toBeFocused();

    const capacity = faker.number.int(INT_MAX);
    await page
      .getByPlaceholder("Enter Capacity", { exact: true })
      .fill(capacity.toString());
    // Pick the unit to commit the quantity and close the suggestions.
    await page
      .getByRole("option", { name: `${capacity} milliliter`, exact: true })
      .click();

    const minimumVolume = faker.number.int(INT_MAX);
    await page
      .getByRole("textbox", { name: "Enter Minimum Volume" })
      .fill(minimumVolume.toString());

    const preparationDescription = faker.lorem.sentence();
    await page
      .getByRole("textbox", { name: "Preparation" })
      .fill(preparationDescription);

    // Submit form
    await page.getByRole("button", { name: /save/i }).click();

    // Verify success notification
    await expect(
      page
        .getByRole("region", { name: "Notifications alt+T" })
        .getByRole("listitem"),
    ).toContainText(/updated/i);

    // Verify all fields on detail page
    await expect(
      page.getByRole("heading", { name: `${definitionTitle}-edited` }),
    ).toBeVisible();
    await expect(
      page.getByText(`${definitionDescription}-edited`),
    ).toBeVisible();
    await expect(page.getByText(status)).toBeVisible();
    await expect(page.getByText(derivedFromURI)).toBeVisible();
    await expect(page.getByText(typeCollected)).toBeVisible();
    await expect(page.getByText(collectionOption)).toBeVisible();
    await expect(page.getByText(preparationOption)).toBeVisible();
    await expect(
      page.getByText(new RegExp(`Is Derived${isDerived ? "Yes" : "No"}`, "i")),
    ).toBeVisible();
    await expect(
      page.getByText(
        new RegExp(`Single Use${isSingleUse ? "Yes" : "No"}`, "i"),
      ),
    ).toBeVisible();
    await expect(page.getByText(requirement)).toBeVisible();
    await expect(
      page.getByText(new RegExp(`${retentionTime.toFixed(2)}\\s+(hours|days)`)),
    ).toBeVisible();
    await expect(page.getByText(containerDescription)).toBeVisible();
    await expect(page.getByText(preparationDescription)).toBeVisible();
    await expect(
      page.getByText(
        new RegExp(
          `${capacity.toFixed(2)}\\s+(milligram|gram|milliliter|drop|microgram)`,
        ),
      ),
    ).toBeVisible();
    await expect(page.getByText(capOption)).toBeVisible();
    await expect(
      page.getByText(minimumVolume.toString(), { exact: true }),
    ).toBeVisible();

    await page.getByRole("link", { name: "Edit", exact: true }).click();
    await page
      .getByRole("button", { name: "Remove Collection", exact: true })
      .click();
    await page.getByRole("textbox", { name: "Derived From URI" }).clear();
    const saved = page.waitForResponse(
      (res) =>
        res.url().includes("/specimen_definition/") &&
        res.request().method() === "PUT",
    );
    await page.getByRole("button", { name: /save/i }).click();
    const response = await saved;
    expect(response.ok()).toBeTruthy();
    expect(response.request().postDataJSON().collection).toEqual({});
    expect(response.request().postDataJSON().derived_from_uri).toBe("");
    await expect(
      page.getByRole("heading", { name: `${definitionTitle}-edited` }),
    ).toBeVisible();
    await page.reload();
    await expect(
      page.getByRole("heading", { name: `${definitionTitle}-edited` }),
    ).toBeVisible();
    await expect(page.getByText(collectionOption, { exact: true })).toHaveCount(
      0,
    );
    await expect(page.getByText(derivedFromURI)).toHaveCount(0);
  });

  test("a title change keeps the slug", async ({ page }) => {
    const seeded = await createSpecimenDefinition(facilityId);
    const detailPath = `/facility/${facilityId}/settings/specimen_definitions/${seeded.slug}`;
    const newTitle = `${seeded.title} renamed`;
    const title = page.getByRole("textbox", { name: "Title *" });
    const slug = page.getByRole("textbox", { name: "Slug *" });

    await test.step("The edit form opens with the saved title and slug", async () => {
      await page.goto(detailPath);
      await page.getByRole("button", { name: "Edit" }).click();
      await expect(page).toHaveURL(`${detailPath}/edit`);
      await expect(title).toHaveValue(seeded.title);
      await expect(slug).toHaveValue(seeded.slugValue);
    });

    await test.step("A new title saves and leaves the slug unchanged", async () => {
      await title.fill(newTitle);
      await expect(slug).toHaveValue(seeded.slugValue);
      const saved = page.waitForResponse(
        (response) =>
          response.url().includes(`/specimen_definition/${seeded.slug}/`) &&
          response.request().method() === "PUT",
      );
      await page.getByRole("button", { name: /save/i }).click();
      expect((await saved).ok()).toBe(true);
      await expectToast(page, "Specimen Definition updated");
      await expect(page).toHaveURL(detailPath);
      await expect(
        page.getByRole("heading", { name: newTitle, level: 1 }),
      ).toBeVisible();
    });

    await test.step("The saved definition keeps its slug", async () => {
      const stored = await getSpecimenDefinition(facilityId, seeded.slug);
      expect(stored.title).toBe(newTitle);
      expect(stored.slug_config.slug_value).toBe(seeded.slugValue);
    });
  });
});
