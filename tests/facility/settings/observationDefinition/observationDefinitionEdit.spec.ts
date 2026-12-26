import { faker } from "@faker-js/faker";
import { searchRequirementPicker } from "tests/helper/definitionRequirements";
import { expectToast, selectFromFilterSelect } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";
import { expect, test, type Page } from "tests/test";

import {
  createObservationDefinition,
  getObservationDefinition,
} from "./observationDefinitionSeed";

test.use({ storageState: "tests/.auth/user.json" });

const listPath = (facilityId: string) =>
  `/facility/${facilityId}/settings/observation_definitions`;

/** The list row of a definition, after searching for its title. */
async function findRow(page: Page, title: string) {
  await page.getByPlaceholder("Search definitions").fill(title);
  return page.getByRole("row").filter({ hasText: title });
}

test.describe("Update or retire an observation definition", () => {
  let facilityId: string;

  test.beforeEach(() => {
    facilityId = getFacilityId();
  });

  test("editing from the list keeps the slug, adds a rule and opens the detail page", async ({
    page,
  }) => {
    const seeded = await createObservationDefinition(facilityId, {
      rules: [
        {
          title: "Adult range",
          ranges: [{ display: "Normal", min: 1, max: 10 }],
        },
      ],
    });
    const newTitle = `${seeded.title} edited`;

    await test.step("Row Edit opens the prefilled edit form", async () => {
      await page.goto(listPath(facilityId));
      const row = await findRow(page, seeded.title);
      await expect(row).toHaveCount(1);
      await row.getByRole("link", { name: "Edit" }).click();
      await expect(page).toHaveURL(
        `${listPath(facilityId)}/${seeded.slug}/edit`,
      );
      await expect(
        page.getByRole("heading", { name: "Edit Observation Definition" }),
      ).toBeVisible();
      await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue(
        seeded.title,
      );
      await expect(page.getByRole("textbox", { name: "Slug" })).toHaveValue(
        seeded.slugValue,
      );
      await expect(
        page.getByText("Observation Interpretation (1)"),
      ).toBeVisible();
      await expect(page.getByText("Adult range")).toBeVisible();
    });

    await test.step("Changing the title leaves the slug alone", async () => {
      await page.getByRole("textbox", { name: "Title" }).fill(newTitle);
      await expect(page.getByRole("textbox", { name: "Slug" })).toHaveValue(
        seeded.slugValue,
      );
    });

    await test.step("Add a second interpretation rule", async () => {
      await page.getByRole("button", { name: "Add Interpretation" }).click();
      await expect(
        page.getByRole("heading", { name: "Add/Edit Interpretation" }),
      ).toBeVisible();
      await page
        .getByPlaceholder("Untitled interpretation rule")
        .fill("High range");
      const range = page.getByTitle("Range 1");
      await range
        .locator(
          'input[name="qualified_ranges.1.ranges.0.interpretation.display"]',
        )
        .fill("High");
      await range.getByPlaceholder("Min", { exact: true }).fill("10");
      await range.getByPlaceholder("Max", { exact: true }).fill("20");
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await expect(
        page.getByRole("heading", { name: "Add/Edit Interpretation" }),
      ).toHaveCount(0);
      await expect(
        page.getByText("Observation Interpretation (2)"),
      ).toBeVisible();
    });

    await test.step("Save shows the toast and opens the detail page under the same slug", async () => {
      const saved = page.waitForResponse(
        (response) =>
          response.url().includes(`/observation_definition/${seeded.slug}/`) &&
          response.request().method() === "PUT",
      );
      await page.getByRole("button", { name: "Save", exact: true }).click();
      expect((await saved).ok()).toBe(true);
      await expectToast(page, "Observation definition updated successfully");
      await expect(page).toHaveURL(`${listPath(facilityId)}/${seeded.slug}`);
      await expect(
        page.getByRole("heading", { name: newTitle, level: 1 }),
      ).toBeVisible();
    });

    await test.step("After a reload, Technical Details lists both rules in order", async () => {
      await page.reload();
      await expect(
        page.getByRole("heading", { name: newTitle, level: 1 }),
      ).toBeVisible();
      const rules = page.getByText(/^Interpretation #\d/);
      await expect(rules).toHaveText([
        "Interpretation #1 — Adult range",
        "Interpretation #2 — High range",
      ]);
      await expect(
        page.getByText("Normal when value is between 1 and 10", {
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        page.getByText("High when value is between 10 and 20", { exact: true }),
      ).toBeVisible();
      const saved = await getObservationDefinition(facilityId, seeded.slug);
      expect(saved.slug_config.slug_value).toBe(seeded.slugValue);
      expect(saved.title).toBe(newTitle);
    });

    await test.step("The detail page's Edit opens the edit form too", async () => {
      await page.getByRole("link", { name: "Edit", exact: true }).click();
      await expect(
        page.getByRole("heading", { name: "Edit Observation Definition" }),
      ).toBeVisible();
      await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue(
        newTitle,
      );
    });
  });

  test("saving keeps range limits with more than two decimals", async ({
    page,
  }) => {
    const seeded = await createObservationDefinition(facilityId, {
      dataType: "decimal",
      rules: [
        {
          title: "Troponin",
          ranges: [
            { display: "Normal", max: 0.014 },
            { display: "High", min: 0.014 },
          ],
        },
      ],
    });

    await test.step("Change only the title and save", async () => {
      await page.goto(`${listPath(facilityId)}/${seeded.slug}/edit`);
      await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue(
        seeded.title,
      );
      await page
        .getByRole("textbox", { name: "Title" })
        .fill(`${seeded.title} edited`);
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await expectToast(page, "Observation definition updated successfully");
    });

    await test.step("The limits are unchanged", async () => {
      const saved = await getObservationDefinition(facilityId, seeded.slug);
      const [normal, high] = saved.qualified_ranges[0].ranges;
      expect(Number(normal.max)).toBe(0.014);
      expect(Number(high.min)).toBe(0.014);
      await expect(page).toHaveURL(`${listPath(facilityId)}/${seeded.slug}`);
      await expect(page.getByText(/^Normal when .*0\.014$/)).toBeVisible();
      await expect(page.getByText(/^High when .*0\.014$/)).toBeVisible();
    });
  });

  test("retiring hides the definition from the list, Delete and the activity definition picker until it is made Active again", async ({
    page,
  }) => {
    const seeded = await createObservationDefinition(facilityId);

    await test.step("While Active, the activity definition picker offers it", async () => {
      const option = await searchRequirementPicker(
        page,
        facilityId,
        "observation",
        seeded.title,
      );
      await expect(option).toBeVisible();
    });

    await test.step("Delete asks first, naming the definition", async () => {
      await page.goto(`${listPath(facilityId)}/${seeded.slug}`);
      await expect(
        page.getByRole("heading", { name: seeded.title, level: 1 }),
      ).toBeVisible();
      await page.getByRole("button", { name: "Delete" }).click();
      const dialog = page.getByRole("alertdialog");
      await expect(
        dialog.getByRole("heading", { name: "Delete Observation Definition" }),
      ).toBeVisible();
      await expect(dialog.getByText("Warning", { exact: true })).toBeVisible();
      await expect(
        dialog.getByText(`Are you sure you want to delete ${seeded.title}?`),
      ).toBeVisible();
    });

    await test.step("Confirm retires it and opens the list", async () => {
      await page
        .getByRole("alertdialog")
        .getByRole("button", { name: "Confirm" })
        .click();
      await expectToast(page, "Definition deleted successfully");
      await expect(page).toHaveURL(
        new RegExp(`${listPath(facilityId)}(\\?|$)`),
      );
      const saved = await getObservationDefinition(facilityId, seeded.slug);
      expect(saved.status).toBe("retired");
    });

    await test.step("The default Active list no longer shows it; Status=Retired does", async () => {
      await page.getByPlaceholder("Search definitions").fill(seeded.title);
      await expect(
        page.getByText("No observation definitions found"),
      ).toBeVisible();
      await selectFromFilterSelect(page, /status/i, "^retired$");
      await expect(page).toHaveURL(/status=retired/);
      const row = page.getByRole("row").filter({ hasText: seeded.title });
      await expect(row).toHaveCount(1);
      await expect(row.getByText("Retired", { exact: true })).toBeVisible();
    });

    await test.step("A retired definition has no Delete button", async () => {
      await page
        .getByRole("row")
        .filter({ hasText: seeded.title })
        .getByRole("link", { name: "View" })
        .click();
      await expect(
        page.getByRole("heading", { name: seeded.title, level: 1 }),
      ).toBeVisible();
      await expect(page.getByText("Retired", { exact: true })).toBeVisible();
      await expect(page.getByRole("link", { name: "Edit" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Delete" })).toHaveCount(0);
    });

    await test.step("The activity definition picker no longer offers it", async () => {
      const option = await searchRequirementPicker(
        page,
        facilityId,
        "observation",
        seeded.title,
      );
      await expect(option).toHaveCount(0);
      await expect(page.getByText("No results found")).toBeVisible();
    });

    await test.step("Edit from the Retired list and set it Active again", async () => {
      await page.goto(`${listPath(facilityId)}?status=retired`);
      const row = await findRow(page, seeded.title);
      await row.getByRole("link", { name: "Edit" }).click();
      await expect(
        page.getByRole("heading", { name: "Edit Observation Definition" }),
      ).toBeVisible();
      await page.getByRole("combobox", { name: "Status" }).click();
      await page.getByRole("option", { name: "Active", exact: true }).click();
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await expectToast(page, "Observation definition updated successfully");
      await expect(page).toHaveURL(`${listPath(facilityId)}/${seeded.slug}`);
      await expect(page.getByText("Active", { exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "Delete" })).toBeVisible();
    });

    await test.step("Once Active, the picker offers it again", async () => {
      const option = await searchRequirementPicker(
        page,
        facilityId,
        "observation",
        seeded.title,
      );
      await expect(option).toBeVisible();
    });
  });

  test.describe("as a nurse", () => {
    test.use({ storageState: "tests/.auth/nurse.json" });

    test("a nurse can open the edit form but cannot save changes", async ({
      page,
    }) => {
      const seeded = await createObservationDefinition(facilityId);

      await test.step("Open the edit form and change the title", async () => {
        await page.goto(`${listPath(facilityId)}/${seeded.slug}/edit`);
        await expect(
          page.getByRole("heading", { name: "Edit Observation Definition" }),
        ).toBeVisible();
        await page
          .getByRole("textbox", { name: "Title" })
          .fill(`${seeded.title} ${faker.word.noun()}`);
      });

      await test.step("Save is refused and the title is unchanged", async () => {
        const saved = page.waitForResponse(
          (response) =>
            response
              .url()
              .includes(`/observation_definition/${seeded.slug}/`) &&
            response.request().method() === "PUT",
        );
        await page.getByRole("button", { name: "Save", exact: true }).click();
        expect((await saved).status()).toBe(403);
        await expectToast(page, "Access Denied to Observation Definition");
        await expect(page).toHaveURL(
          `${listPath(facilityId)}/${seeded.slug}/edit`,
        );
        expect(
          (await getObservationDefinition(facilityId, seeded.slug)).title,
        ).toBe(seeded.title);
      });
    });
  });
});
