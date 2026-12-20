import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import {
  capOptions,
  collectionOptions,
  INT_MAX,
  MAX_SLUG_LENGTH,
  MIN_SLUG_LENGTH,
  preferenceOptions,
  preparationOptions,
  STATUS_OPTIONS,
  typeCollectedOptions,
} from "tests/facility/settings/specimenDefinitions/specimenDefinitionConstants";
import { getFieldErrorMessage } from "tests/helper/error";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import {
  countSpecimenDefinitions,
  createSpecimenDefinition,
} from "./specimenDefinitionSeed";

// Use the authenticated state
test.use({ storageState: "tests/.auth/user.json" });

/** Fills the required fields of the create form. */
async function fillRequiredFields(
  page: Page,
  {
    title,
    slug,
    description,
    status,
    typeCollected,
  }: {
    title: string;
    slug: string;
    description: string;
    status: string;
    typeCollected: string;
  },
) {
  await page.getByRole("textbox", { name: "Title *" }).fill(title);
  await page.getByRole("textbox", { name: "Slug *" }).fill(slug);
  await page.getByRole("textbox", { name: "Description *" }).fill(description);
  await page.getByRole("combobox", { name: "Status *" }).click();
  await page.getByRole("option", { name: status }).click();
  await page.getByRole("combobox", { name: "Type Collected *" }).click();
  await page.getByRole("option", { name: typeCollected }).click();
  // The closing list returns focus to its trigger; text typed before
  // that lands in the trigger instead of the next field.
  await expect(
    page.getByRole("combobox", { name: "Type Collected *" }),
  ).toBeFocused();
}

/** Waits for the create POST that Save sends. */
function waitForCreate(page: Page, facilityId: string) {
  return page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname ===
        `/api/v1/facility/${facilityId}/specimen_definition/` &&
      response.request().method() === "POST",
  );
}

test.describe("Specimen Definitions Create", () => {
  let facilityId: string;

  // Faker data - generated fresh for each test
  let definitionTitle: string;
  let definitionDescription: string;
  let definitionSlug: string;
  let status: string;
  let typeCollected: string;

  test.beforeEach(async ({ page }) => {
    facilityId = getFacilityId();

    // Unique, and picked by its exact name: element names repeat and nest
    // ("Tin" is in "Platinum").
    definitionTitle = `${faker.science.chemicalElement().name} ${faker.string.alphanumeric(6)}`;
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

  test("should create specimen definition with all fields", async ({
    page,
  }) => {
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

    const derivedFromURI = faker.internet.url();
    await page
      .getByRole("textbox", { name: "Derived From URI" })
      .fill(derivedFromURI);

    const collectionOption = faker.helpers.arrayElement(collectionOptions);
    await page
      .getByRole("combobox", { name: "Collection", exact: true })
      .click();
    await page.getByRole("option", { name: collectionOption }).click();

    const expectedQuantity = page.getByRole("combobox", {
      name: "Expected Quantity",
    });
    for (const invalidValue of [".", "1.999"]) {
      await expectedQuantity.fill("3");
      await expectedQuantity.fill(invalidValue);
      await expectedQuantity.press("Escape");
      await page.getByRole("button", { name: /save/i }).click();
      await expect(expectedQuantity).toHaveAttribute("aria-invalid", "true");
      await expect(expectedQuantity).toHaveAccessibleDescription(/quantity/i);
    }
    await expectedQuantity.fill("3.00");
    await page
      .getByRole("option", { name: "3.00 milliliter", exact: true })
      .click();
    await page
      .getByRole("combobox", { name: "Collection Method", exact: true })
      .click();
    await page.getByRole("option", { name: "Aspiration - action" }).click();
    await page
      .getByRole("combobox", { name: "Body Site", exact: true })
      .click();
    await page
      .getByPlaceholder("Select Body Site")
      .fill("Distal phalanx of hallux");
    await page
      .getByRole("option", { name: /Distal phalanx of hallux/i })
      .first()
      .click();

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

    // Apply status filter before searching
    await page.getByRole("button", { name: /^Status/ }).click();
    await page
      .getByRole("menuitemradio", { name: status.toLowerCase() })
      .click();

    // Search for the newly created definition
    await page
      .getByRole("textbox", { name: "Search definitions" })
      .fill(definitionTitle);

    // Verify it appears in the list
    const tableBody = page.locator('[data-slot="table-body"]');
    await expect(tableBody).toContainText(definitionTitle);
    await expect(tableBody).toContainText(definitionDescription);
    await expect(tableBody).toContainText(status);

    // Navigate to View page to verify all details
    await page
      .getByRole("row")
      .filter({
        has: page.getByRole("cell", { name: definitionTitle, exact: true }),
      })
      .getByRole("link", { name: /view/i })
      .click();

    // Verify all fields on detail page
    await expect(
      page.getByRole("heading", { name: definitionTitle }),
    ).toBeVisible();
    await expect(page.getByText(definitionDescription)).toBeVisible();
    await expect(page.getByText(status)).toBeVisible();
    await expect(page.getByText(derivedFromURI)).toBeVisible();
    await expect(page.getByText(typeCollected)).toBeVisible();
    await expect(page.getByText(collectionOption)).toBeVisible();
    await expect(page.getByText("3 milliliter", { exact: true })).toBeVisible();
    await expect(
      page.getByText("Aspiration - action", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Distal phalanx of hallux", { exact: true }),
    ).toBeVisible();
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
      page
        .locator("div")
        .filter({ hasText: /^Capacity/ })
        .getByText(new RegExp(`\\b${capacity}\\.00\\b`)),
    ).toBeVisible();
    await expect(page.getByText(capOption)).toBeVisible();
    await expect(
      page
        .locator("div")
        .filter({ hasText: /^Minimum Volume/ })
        .getByText(new RegExp(`\\b${minimumVolume}(\\.00)?\\b`)),
    ).toBeVisible();
  });

  test("should create specimen definition with all required fields", async ({
    page,
  }) => {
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

    // Verify it appears in the list
    const tableBody = page.locator('[data-slot="table-body"]');
    await expect(tableBody).toContainText(definitionTitle);
    await expect(tableBody).toContainText(definitionDescription);
    await expect(tableBody).toContainText(status);

    // Navigate to View page to verify all details
    await page
      .getByRole("row")
      .filter({
        has: page.getByRole("cell", { name: definitionTitle, exact: true }),
      })
      .getByRole("link", { name: /view/i })
      .click();

    // Verify all fields on detail page
    await expect(
      page.getByRole("heading", { name: definitionTitle }),
    ).toBeVisible();
    await expect(page.getByText(definitionDescription)).toBeVisible();
    await expect(page.getByText(status)).toBeVisible();
    await expect(page.getByText(typeCollected)).toBeVisible();
  });

  test("should show validation errors when trying to save without required fields", async ({
    page,
  }) => {
    await page.getByRole("link", { name: "Add Definition" }).click();

    // Click save without filling any required fields
    await page.getByRole("button", { name: /save/i }).click();

    await expect(
      getFieldErrorMessage(page.getByRole("textbox", { name: "Title *" })),
    ).toBeVisible();

    await expect(
      getFieldErrorMessage(page.getByRole("textbox", { name: "Slug *" })),
    ).toBeVisible();

    await expect(
      getFieldErrorMessage(
        page.getByRole("textbox", { name: "Description *" }),
      ),
    ).toBeVisible();

    await expect(
      getFieldErrorMessage(
        page.getByRole("combobox", { name: "Type Collected *" }),
      ),
    ).toBeVisible();
  });

  test("should reject whitespace-only input in required text fields", async ({
    page,
  }) => {
    await page.getByRole("link", { name: "Add Definition" }).click();

    const whitespace = "   ";
    const fields = ["Title *", "Description *"];

    for (const field of fields) {
      await page.getByRole("textbox", { name: field }).fill(whitespace);
    }

    await page.getByRole("button", { name: /save/i }).click();

    for (const field of fields) {
      const errorMessage = getFieldErrorMessage(
        page.getByRole("textbox", { name: field }),
      );
      await expect(errorMessage).toBeVisible();
      await expect(errorMessage).toHaveText("This field is required");
    }
  });

  test("should auto-populate slug from title", async ({ page }) => {
    await page.getByRole("link", { name: "Add Definition" }).click();

    await page.getByRole("textbox", { name: "Title *" }).fill(definitionTitle);
    await page.getByRole("textbox", { name: "Title *" }).blur();

    const slugField = page.getByRole("textbox", { name: "Slug *" });
    await expect(slugField).toHaveValue(/.+/);
    const slugValue = await slugField.inputValue();

    const expectedSlugPattern = definitionTitle
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "");

    expect(slugValue).toContain(expectedSlugPattern);
  });

  test("verify slug validation of 5 - 50 character", async ({ page }) => {
    await page.getByRole("link", { name: "Add Definition" }).click();

    await page.getByRole("textbox", { name: "Title *" }).fill(definitionTitle);
    await page
      .getByRole("textbox", { name: "Description *" })
      .fill(definitionDescription);
    await page.getByRole("combobox", { name: "Type Collected *" }).click();
    await page.getByRole("option", { name: typeCollected }).click();
    // The closing list returns focus to its trigger; text typed before
    // that lands in the trigger instead of the next field.
    await expect(
      page.getByRole("combobox", { name: "Type Collected *" }),
    ).toBeFocused();

    const shortSlug = faker.string.alphanumeric(MIN_SLUG_LENGTH - 1);
    await page.getByRole("textbox", { name: "Slug *" }).fill(shortSlug);

    await page.getByRole("combobox", { name: "Status *" }).click();
    await page.getByRole("option", { name: status }).click();

    // Try to submit
    await page.getByRole("button", { name: /save/i }).click();
    const errorMessage = getFieldErrorMessage(
      page.getByRole("textbox", { name: "Slug *" }),
    );
    await expect(errorMessage).toBeVisible();
    await expect(errorMessage).toHaveText(/at least \d+.*at most 50/i);

    // Test: Slug too long (more than 50 characters)
    const longSlug = faker.string.alphanumeric(MAX_SLUG_LENGTH + 1);
    await page.getByRole("textbox", { name: "Slug *" }).fill(longSlug);

    // Try to submit
    await page.getByRole("button", { name: /save/i }).click();

    await expect(errorMessage).toBeVisible();
    await expect(errorMessage).toHaveText(/at least \d+.*at most 50/i);

    const validSlug = faker.string.alphanumeric(
      faker.number.int({ min: MIN_SLUG_LENGTH, max: MAX_SLUG_LENGTH }),
    );
    await page.getByRole("textbox", { name: "Slug *" }).fill(validSlug);
    await page.getByRole("button", { name: /save/i }).click();

    await expect(page).not.toHaveURL(/\/new$/);
  });

  test("should reject a malformed Derived From URI and save once it is cleared", async ({
    page,
  }) => {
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

    const derivedFromURIField = page.getByRole("textbox", {
      name: "Derived From URI",
    });
    await derivedFromURIField.fill(faker.lorem.words(2));
    await page.getByRole("button", { name: /save/i }).click();
    await expect(getFieldErrorMessage(derivedFromURIField)).toHaveText(
      "Please enter a valid URL",
    );

    await derivedFromURIField.clear();
    await page.getByRole("button", { name: /save/i }).click();

    await expectToast(page, "Specimen definition created");
    await expect(page).not.toHaveURL(/\/new$/);
  });

  test("the same patient preparation cannot be added twice", async ({
    page,
  }) => {
    const preparation = faker.helpers.arrayElement(preparationOptions);
    // Only the first picker is named by the field label; the empty one shows
    // its placeholder.
    const emptyPicker = page
      .getByRole("combobox")
      .filter({ hasText: "Select Patient Preparation" });

    await test.step("Add a patient preparation", async () => {
      await page.getByRole("link", { name: "Add Definition" }).click();
      await page.getByRole("button", { name: "Add", exact: true }).click();
      await emptyPicker.click();
      await page.getByRole("option", { name: preparation }).click();
      await expect(
        page.getByRole("combobox", { name: "Patient Preparation" }),
      ).toContainText(preparation);
    });

    await test.step("Adding the same preparation again is refused", async () => {
      await page.getByRole("button", { name: "Add", exact: true }).click();
      await emptyPicker.click();
      await page.getByRole("option", { name: preparation }).click();
      await expectToast(
        page,
        "This patient preparation has already been added",
      );
      await expect(emptyPicker).toHaveCount(1);
      await expect(
        page.getByRole("combobox").filter({ hasText: preparation }),
      ).toHaveCount(1);
    });
  });

  test("an expected quantity typed without picking a unit takes the first unit", async ({
    page,
  }) => {
    const title = `${definitionTitle} ${faker.string.alphanumeric(6)}`;
    // The v3.1 doc says a quantity without a unit shows "This field is
    // required". The input assigns the first unit as soon as a value is
    // typed (ComboboxQuantityInput), so the definition saves with it.

    await test.step("Fill the required fields", async () => {
      await page.getByRole("link", { name: "Add Definition" }).click();
      await fillRequiredFields(page, {
        title,
        slug: definitionSlug,
        description: definitionDescription,
        status,
        typeCollected,
      });
    });

    await test.step("A quantity typed without a unit takes the first unit", async () => {
      const expectedQuantity = page.getByRole("combobox", {
        name: "Expected Quantity",
      });
      await expectedQuantity.fill("3");
      // The first unit is shown beside the value as soon as it is typed.
      await expect(expectedQuantity.locator("xpath=..")).toContainText(
        "milligram",
      );
      await expectedQuantity.press("Tab");
      await expect(expectedQuantity).toHaveValue("3");
      await expect(expectedQuantity).toHaveAttribute("aria-invalid", "false");
    });

    await test.step("The definition saves with that unit", async () => {
      const created = waitForCreate(page, facilityId);
      await page.getByRole("button", { name: /save/i }).click();
      const response = await created;
      expect(response.ok()).toBe(true);
      expect(
        response.request().postDataJSON().collection.quantity.unit.display,
      ).toBe("milligram");
      await expectToast(page, "Specimen definition created");
      expect(await countSpecimenDefinitions(facilityId, title)).toBe(1);
    });
  });

  test("a duplicate slug is refused and nothing is saved", async ({ page }) => {
    const existing = await createSpecimenDefinition(facilityId);
    const title = `${definitionTitle} ${faker.string.alphanumeric(6)}`;

    await test.step("Fill the form with an existing slug", async () => {
      await page.getByRole("link", { name: "Add Definition" }).click();
      await fillRequiredFields(page, {
        title,
        slug: existing.slugValue,
        description: definitionDescription,
        status,
        typeCollected,
      });
    });

    await test.step("Save is refused and nothing is saved", async () => {
      const created = waitForCreate(page, facilityId);
      await page.getByRole("button", { name: /save/i }).click();
      expect((await created).status()).toBe(400);
      await expectToast(
        page,
        "Specimen Definition with this slug already exists.",
      );
      await expect(page).toHaveURL(/\/specimen_definitions\/new$/);
      expect(await countSpecimenDefinitions(facilityId, title)).toBe(0);
    });
  });

  test.describe("as a nurse", () => {
    test.use({ storageState: "tests/.auth/nurse.json" });

    test("a nurse cannot create a specimen definition", async ({ page }) => {
      const title = `${definitionTitle} ${faker.string.alphanumeric(6)}`;

      await test.step("Fill the required fields", async () => {
        await page.getByRole("link", { name: "Add Definition" }).click();
        await fillRequiredFields(page, {
          title,
          slug: definitionSlug,
          description: definitionDescription,
          status,
          typeCollected,
        });
      });

      await test.step("Save is refused and nothing is saved", async () => {
        const created = waitForCreate(page, facilityId);
        await page.getByRole("button", { name: /save/i }).click();
        expect((await created).status()).toBe(403);
        await expectToast(page, "Access Denied to Specimen Definition");
        await expect(page).toHaveURL(/\/specimen_definitions\/new$/);
        expect(await countSpecimenDefinitions(facilityId, title)).toBe(0);
      });
    });
  });
});
