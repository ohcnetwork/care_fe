import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";

import { getFieldErrorMessage } from "tests/helper/error";
import {
  createObservationDefinition,
  openDefinitionDetail,
  type SeededObservationDefinition,
} from "tests/helper/observationDefinition";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

/**
 * `/facility/:facilityId/settings/observation_definitions/:observationSlug/edit`
 * (`ObservationDefinitionForm` in edit mode). The existing specs in this folder
 * all run on `/new`.
 *
 * Each test seeds its own definition through the create form, so the tests are
 * independent and nothing depends on fixture data that may already be retired.
 */
test.describe("Observation definition edit", () => {
  let facilityId: string;
  let definition: SeededObservationDefinition;

  test.beforeEach(async ({ page }) => {
    facilityId = getFacilityId();
    definition = await createObservationDefinition(page, facilityId);
    await openDefinitionDetail(page, facilityId, definition.title);
    await page.getByRole("link", { name: "Edit" }).click();
    await expect(
      page.getByRole("heading", { name: "Edit Observation Definition" }),
    ).toBeVisible();
  });

  test("prefills the saved definition in the edit form", async ({ page }) => {
    await test.step("Verify the text fields carry the saved values", async () => {
      await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue(
        definition.title,
      );
      await expect(page.getByRole("textbox", { name: "Slug" })).toHaveValue(
        definition.slug,
      );
      await expect(
        page.getByRole("textbox", { name: "Description" }),
      ).toHaveValue(definition.description);
    });

    await test.step("Verify the selects and the LOINC code carry the saved values", async () => {
      await expect(
        page.getByRole("combobox", { name: "Category" }),
      ).toContainText("Laboratory");
      await expect(
        page.getByRole("combobox", { name: "Data Type" }),
      ).toContainText("Quantity");
      await expect(
        page.getByRole("combobox", { name: "Status" }),
      ).toContainText("Active");
      await expect(
        page.getByRole("combobox", { name: "LOINC Code" }),
      ).toContainText(definition.code);
    });

    await test.step("Verify the submit button reads Save, not Create", async () => {
      await expect(
        page.getByRole("button", { name: "Save", exact: true }),
      ).toBeEnabled();
      await expect(
        page.getByRole("button", { name: "Create", exact: true }),
      ).toHaveCount(0);
    });
  });

  test("saves a changed title and leaves the other fields intact", async ({
    page,
  }) => {
    const newTitle = `${definition.title} ${faker.string.alphanumeric({
      length: 5,
      casing: "lower",
    })}`;

    await test.step("Change only the Title and save", async () => {
      await page.getByRole("textbox", { name: "Title" }).fill(newTitle);

      const updated = page.waitForResponse(
        (response) =>
          response.request().method() === "PUT" &&
          new URL(response.url()).pathname.includes("/observation_definition/"),
      );
      await page.getByRole("button", { name: "Save", exact: true }).click();
      expect((await updated).status()).toBe(200);
    });

    await test.step("Verify the toast and the redirect to the detail page", async () => {
      await expectToast(page, "Observation definition updated successfully");
      await expect(page).toHaveURL(
        new RegExp(`/observation_definitions/${definition.slug}$`),
      );
      await expect(
        page.getByRole("heading", { level: 1, name: newTitle }),
      ).toBeVisible();
    });

    await test.step("Verify the description was not clobbered and the change survives a reload", async () => {
      await expect(page.getByText(definition.description)).toBeVisible();
      await page.reload();
      await expect(
        page.getByRole("heading", { level: 1, name: newTitle }),
      ).toBeVisible();
      await expect(page.getByText(definition.description)).toBeVisible();
    });
  });

  test("rejects a whitespace-only title and stays on the edit page", async ({
    page,
  }) => {
    await test.step("Submit a whitespace-only Title", async () => {
      await page.getByRole("textbox", { name: "Title" }).fill("   ");
      await page.getByRole("button", { name: "Save", exact: true }).click();
    });

    await test.step("Verify the exact error and that no navigation happened", async () => {
      const error = getFieldErrorMessage(
        page.getByRole("textbox", { name: "Title" }),
      );
      await expect(error).toBeVisible();
      await expect(error).toHaveText("This field is required");
      await expect(page).toHaveURL(/\/edit$/);
    });
  });

  test("rejects a slug shorter than five characters", async ({ page }) => {
    await test.step("Submit a four-character slug", async () => {
      await page.getByRole("textbox", { name: "Slug" }).fill("abcd");
      await page.getByRole("button", { name: "Save", exact: true }).click();
    });

    await test.step("Verify the character-count error and that no navigation happened", async () => {
      const error = getFieldErrorMessage(
        page.getByRole("textbox", { name: "Slug" }),
      );
      await expect(error).toBeVisible();
      await expect(error).toHaveText(
        "Must be at least 5 characters and at most 50 characters",
      );
      await expect(page).toHaveURL(/\/edit$/);
    });
  });

  test("discards an edit when Cancel is clicked", async ({ page }) => {
    await test.step("Type a new title, then cancel", async () => {
      await page
        .getByRole("textbox", { name: "Title" })
        .fill(`${definition.title} discarded`);
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(page).not.toHaveURL(/\/edit$/);
    });

    await test.step("Verify the saved title is unchanged", async () => {
      await openDefinitionDetail(page, facilityId, definition.title);
      await expect(
        page.getByRole("heading", { level: 1, name: definition.title }),
      ).toBeVisible();
    });
  });
});
