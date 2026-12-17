import { expect, test, type Page } from "@playwright/test";
import { getFieldErrorMessage } from "tests/helper/error";
import { expectToast, selectFromFilterSelect } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import {
  countObservationDefinitions,
  createObservationDefinition,
  uniqueObservationTitle,
} from "./observationDefinitionSeed";

const listPath = (facilityId: string) =>
  `/facility/${facilityId}/settings/observation_definitions`;

/**
 * Fills the required fields of the create form. Category Laboratory, data
 * type Integer and the LOINC code "Procedure", unless `status` says
 * otherwise the status stays at its default (Active).
 */
async function fillRequiredFields(
  page: Page,
  {
    title,
    description,
    status,
  }: { title: string; description: string; status?: string },
) {
  await page.getByRole("textbox", { name: "Title *" }).fill(title);
  await page.getByRole("textbox", { name: "Description *" }).fill(description);
  await page.getByRole("combobox", { name: "Category" }).click();
  await page.getByRole("option", { name: "Laboratory" }).first().click();
  if (status) {
    await page.getByRole("combobox", { name: "Status" }).click();
    await page.getByRole("option", { name: status, exact: true }).click();
  }
  await page.getByRole("combobox", { name: "Data Type" }).click();
  await page.getByRole("option", { name: "Integer" }).first().click();
  await page.getByRole("combobox", { name: "LOINC Code *" }).click();
  await page.getByPlaceholder("Search for observation codes").fill("procedure");
  // The admin's recently picked codes come first when they contain the
  // search ("Demonstrates knowledge of … the procedure", picked by the
  // activity definition specs): pick a code named exactly "Procedure". It
  // can be listed twice, under Recently Used and under Results.
  await page
    .getByRole("option", { name: "Procedure", exact: true })
    .first()
    .click();
  await expect(
    page.getByRole("combobox", { name: "LOINC Code *" }),
  ).toContainText("Procedure");
}

/** Waits for the create POST that the Create button sends. */
function waitForCreate(page: Page) {
  return page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/v1/observation_definition/" &&
      response.request().method() === "POST",
  );
}

// Use the authenticated state
test.use({ storageState: "tests/.auth/user.json" });

test.describe("Observation Definitions Create", () => {
  let facilityId: string;

  test.beforeEach(async ({ page }) => {
    facilityId = getFacilityId();
    await page.goto(
      `/facility/${facilityId}/settings/observation_definitions/new`,
    );
  });

  test("should reject whitespace-only input in required text fields", async ({
    page,
  }) => {
    const whitespace = "   ";
    const fields = ["Title *", "Description *"];

    for (const field of fields) {
      await page.getByRole("textbox", { name: field }).fill(whitespace);
    }

    await page.getByRole("button", { name: "Create" }).click();

    for (const field of fields) {
      const errorMessage = getFieldErrorMessage(
        page.getByRole("textbox", { name: field }),
      );
      await expect(errorMessage).toBeVisible();
      await expect(errorMessage).toHaveText("This field is required");
    }
  });

  test.describe("Interpretation ranges", () => {
    test("should reject whitespace-only input in required text fields", async ({
      page,
    }) => {
      await page.getByRole("button", { name: "Add Interpretation" }).click();

      const range = page.getByTitle("Range 1");
      const displayInput = range.locator(
        'input[name="qualified_ranges.0.ranges.0.interpretation.display"]',
      );

      await test.step("Fill the range with a whitespace-only display", async () => {
        await displayInput.fill("   ");
        await range.getByPlaceholder("Min", { exact: true }).fill("10");
        await range.getByPlaceholder("Max", { exact: true }).fill("100");
      });

      await page.getByRole("button", { name: "Save", exact: true }).click();

      const errorMessage = getFieldErrorMessage(displayInput);
      await expect(errorMessage).toBeVisible();
      await expect(errorMessage).toHaveText("Display is required");
    });
  });

  test("a created definition opens the list, a Draft shows only under its status, and the detail page shows the saved fields", async ({
    page,
  }) => {
    const { title } = uniqueObservationTitle("E2E Draft Observation");
    const description = `Draft observation ${Date.now()}`;

    await test.step("Add Definition opens an empty form", async () => {
      await page.goto(listPath(facilityId));
      await page.getByRole("link", { name: "Add Definition" }).click();
      await expect(page).toHaveURL(`${listPath(facilityId)}/new`);
      await expect(
        page.getByRole("heading", { name: "Create Observation Definition" }),
      ).toBeVisible();
      await expect(page.getByRole("combobox", { name: "Status" })).toHaveText(
        "Active",
      );
      await expect(
        page.getByText("No interpretations configured"),
      ).toBeVisible();
    });

    await test.step("Create a Draft definition", async () => {
      await fillRequiredFields(page, { title, description, status: "Draft" });
      const created = waitForCreate(page);
      await page.getByRole("button", { name: "Create", exact: true }).click();
      expect((await created).ok()).toBe(true);
      await expectToast(page, "Observation definition created successfully");
      await expect(page).toHaveURL(new RegExp(`${listPath(facilityId)}\\?`));
    });

    await test.step("The default Active list hides it; Status=Draft lists it", async () => {
      await page.getByPlaceholder("Search definitions").fill(title);
      await expect(
        page.getByText("No observation definitions found"),
      ).toBeVisible();
      await selectFromFilterSelect(page, /status/i, "^draft$");
      await expect(page).toHaveURL(/status=draft/);
      const row = page.getByRole("row").filter({ hasText: title });
      await expect(row).toHaveCount(1);
      await expect(row.getByText("Draft", { exact: true })).toBeVisible();
      await expect(row.getByText("Laboratory", { exact: true })).toBeVisible();
      await row.getByRole("link", { name: "View" }).click();
    });

    await test.step("The detail page shows the saved fields", async () => {
      await expect(
        page.getByRole("heading", { name: title, level: 1 }),
      ).toBeVisible();
      await expect(page.getByText("Draft", { exact: true })).toBeVisible();
      await expect(page.getByText(description)).toBeVisible();
      await expect(page.getByText("Laboratory", { exact: true })).toBeVisible();
      await expect(page.getByText("Procedure", { exact: true })).toBeVisible();
      await expect(page.getByText("http://loinc.org").first()).toBeVisible();
      await expect(page.getByText("integer", { exact: true })).toBeVisible();
      await expect(page.getByText("Observation Interpretation")).toHaveCount(0);
    });
  });

  test("Cancel leaves the form without creating a definition", async ({
    page,
  }) => {
    const { title } = uniqueObservationTitle("E2E Cancelled Observation");

    await test.step("Enter a title, then Cancel", async () => {
      await page.goto(listPath(facilityId));
      await page.getByRole("link", { name: "Add Definition" }).click();
      await page.getByRole("textbox", { name: "Title *" }).fill(title);
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
    });

    await test.step("The list opens and nothing is saved", async () => {
      await expect(page).toHaveURL(
        new RegExp(`${listPath(facilityId)}(\\?|$)`),
      );
      await expect(
        page.getByRole("heading", { name: "Observation Definitions" }),
      ).toBeVisible();
      expect(await countObservationDefinitions(facilityId, title)).toBe(0);
    });
  });

  test("a duplicate slug is refused and nothing is saved", async ({ page }) => {
    const existing = await createObservationDefinition(facilityId);
    const { title } = uniqueObservationTitle("E2E Duplicate Slug");

    await test.step("Fill the form with an existing slug", async () => {
      await fillRequiredFields(page, { title, description: "Duplicate slug" });
      await page
        .getByRole("textbox", { name: "Slug *" })
        .fill(existing.slugValue);
    });

    await test.step("Create is refused and nothing is saved", async () => {
      const created = waitForCreate(page);
      await page.getByRole("button", { name: "Create", exact: true }).click();
      expect((await created).status()).toBe(400);
      await expectToast(page, "Slug already exists.");
      await expect(page).toHaveURL(`${listPath(facilityId)}/new`);
      expect(await countObservationDefinitions(facilityId, title)).toBe(0);
    });
  });

  test("overlapping ranges are refused on Create; ranges that only share an end value are not", async ({
    page,
  }) => {
    const { title } = uniqueObservationTitle("E2E Overlap");
    await fillRequiredFields(page, {
      title,
      description: "Overlapping ranges",
    });

    const setRange = async (
      index: number,
      display: string,
      min: string,
      max: string,
    ) => {
      const range = page.getByTitle(`Range ${index + 1}`);
      await range
        .locator(
          `input[name="qualified_ranges.0.ranges.${index}.interpretation.display"]`,
        )
        .fill(display);
      await range.getByPlaceholder("Min", { exact: true }).fill(min);
      await range.getByPlaceholder("Max", { exact: true }).fill(max);
    };

    await test.step("Ranges 1–10 and 5–20 save in the rule editor", async () => {
      await page.getByRole("button", { name: "Add Interpretation" }).click();
      await setRange(0, "Low", "1", "10");
      await page
        .getByText("RangesAdd")
        .getByRole("button", { name: "Add" })
        .click();
      await setRange(1, "High", "5", "20");
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await expect(
        page.getByText("Observation Interpretation (1)"),
      ).toBeVisible();
    });

    await test.step("Create is refused with the overlap error", async () => {
      const created = waitForCreate(page);
      await page.getByRole("button", { name: "Create", exact: true }).click();
      expect((await created).status()).toBe(400);
      await expectToast(
        page,
        "Value error, Overlapping ranges detected between min-max values in the ranges array.",
      );
      await expect(page).toHaveURL(`${listPath(facilityId)}/new`);
      expect(await countObservationDefinitions(facilityId, title)).toBe(0);
    });

    await test.step("Ranges 1–10 and 10–20 share an end value and save", async () => {
      await page.getByRole("button", { name: "Edit interpretation" }).click();
      await setRange(1, "High", "10", "20");
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await expect(
        page.getByRole("heading", { name: "Add/Edit Interpretation" }),
      ).toHaveCount(0);
      const created = waitForCreate(page);
      await page.getByRole("button", { name: "Create", exact: true }).click();
      expect((await created).ok()).toBe(true);
      await expectToast(page, "Observation definition created successfully");
      expect(await countObservationDefinitions(facilityId, title)).toBe(1);
    });
  });

  test.describe("as a nurse", () => {
    test.use({ storageState: "tests/.auth/nurse.json" });

    test("a nurse cannot create an observation definition", async ({
      page,
    }) => {
      const { title } = uniqueObservationTitle("E2E Nurse Observation");

      await test.step("Fill the required fields", async () => {
        await fillRequiredFields(page, { title, description: "Nurse attempt" });
      });

      await test.step("Create is refused and nothing is saved", async () => {
        const created = waitForCreate(page);
        await page.getByRole("button", { name: "Create", exact: true }).click();
        expect((await created).status()).toBe(403);
        await expectToast(page, "Access Denied to Observation Definition");
        await expect(page).toHaveURL(`${listPath(facilityId)}/new`);
        expect(await countObservationDefinitions(facilityId, title)).toBe(0);
      });
    });
  });
});
