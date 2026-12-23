import { expect, test, type Page } from "@playwright/test";
import { facilityRootOrganizationId } from "tests/helper/roleUser";
import { expectAndDismissToast } from "tests/helper/ui";
import {
  createFacilityValueSet,
  shareFacilityValueSet,
} from "tests/helper/valueSet";
import { getFacilityId } from "tests/support/facilityId";

import {
  noValueSetsFound,
  saveButton,
  saveStatus,
  searchValueSets,
  uniqueValueSet,
  valuesetsPath,
} from "./valuesetFacilityUi";

/** Picks a status in the list's Status filter (beside Search ValueSets). */
async function filterByStatus(page: Page, status: string) {
  await page.getByRole("combobox", { name: "Status" }).click();
  await page.getByRole("option", { name: status, exact: true }).click();
}

/** Picks a status in the editor's Status field. */
async function setStatus(page: Page, status: string) {
  await page.getByRole("combobox", { name: "Status *" }).click();
  await page.getByRole("option", { name: status, exact: true }).click();
}

test.describe("Update or retire a facility value set", () => {
  let facilityId: string;

  test.beforeEach(() => {
    facilityId = getFacilityId();
  });

  test.describe("as a superuser", () => {
    test.use({ storageState: "tests/.auth/user.json" });

    test("edit, retire and reactivate a facility value set", async ({
      page,
    }) => {
      const { name, slug } = uniqueValueSet("E2E Edit VS");
      const description = `Before edit ${slug}`;
      const edited = `After edit ${slug}`;
      await createFacilityValueSet({ facilityId, name, slug, description });

      await test.step("Row Edit opens Edit ValueSet with nothing to save yet", async () => {
        await page.goto(valuesetsPath(facilityId));
        const row = await searchValueSets(page, name);
        await expect(row).toHaveCount(1);
        await expect(
          row.getByText(`Slug: ${slug}`, { exact: true }),
        ).toBeVisible();
        await expect(row.getByText("Active", { exact: true })).toBeVisible();
        await row.getByRole("link", { name: "Edit" }).click();
        await expect(
          page.getByRole("heading", { name: "Edit ValueSet" }),
        ).toBeVisible();
        await expect(page.getByRole("textbox", { name: "Name *" })).toHaveValue(
          name,
        );
        await expect(page.getByRole("textbox", { name: "Slug *" })).toHaveValue(
          slug,
        );
        await expect(
          page.getByRole("textbox", { name: "Slug *" }),
        ).toBeDisabled();
        await expect(saveStatus(page)).toHaveText("No changes to save");
        await expect(saveButton(page)).toBeDisabled();
      });

      await test.step("An edit enables Save; the back arrow asks before leaving", async () => {
        await page.getByRole("textbox", { name: /^Description/ }).fill(edited);
        await expect(saveStatus(page)).toHaveText("Unsaved changes");
        await expect(saveButton(page)).toBeEnabled();

        // The prompt is the browser's confirm dialog; dismiss it to stay.
        let prompt = "";
        page.once("dialog", (dialog) => {
          prompt = dialog.message();
          void dialog.dismiss();
        });
        await page.getByRole("button", { name: "Back to ValueSets" }).click();
        await expect
          .poll(() => prompt)
          .toBe("You have unsaved changes. Leave without saving?");
        await expect(page).toHaveURL(/\/valuesets\/[0-9a-f-]+\/edit$/);
        await expect(
          page.getByRole("textbox", { name: /^Description/ }),
        ).toHaveValue(edited);
      });

      await test.step("Retire it and save: back on the list with the toast", async () => {
        await setStatus(page, "Retired");
        const saved = page.waitForResponse(
          (response) =>
            /\/api\/v1\/valueset\/[0-9a-f-]+\/$/.test(
              new URL(response.url()).pathname,
            ) && response.request().method() === "PUT",
        );
        await saveButton(page).click();
        const response = await saved;
        expect(response.ok()).toBe(true);
        expect(response.request().postDataJSON()).toMatchObject({
          slug,
          status: "retired",
          description: edited,
        });
        await expectAndDismissToast(page, "ValueSet updated successfully");
        await expect(page).toHaveURL(
          new RegExp(`${valuesetsPath(facilityId)}(\\?|$)`),
        );
      });

      await test.step("The Active list no longer shows it; Status Retired does", async () => {
        await searchValueSets(page, name);
        await expect(noValueSetsFound(page)).toBeVisible();
        await filterByStatus(page, "Retired");
        const row = page
          .getByRole("row")
          .filter({ has: page.getByText(name, { exact: true }) });
        await expect(row).toHaveCount(1);
        await expect(row.getByText("Retired", { exact: true })).toBeVisible();
        await expect(row.getByText(edited, { exact: true })).toBeVisible();
        await row.getByRole("link", { name: "Edit" }).click();
      });

      await test.step("Setting it Active again lists it under Active", async () => {
        await expect(
          page.getByRole("heading", { name: "Edit ValueSet" }),
        ).toBeVisible();
        await setStatus(page, "Active");
        await saveButton(page).click();
        await expectAndDismissToast(page, "ValueSet updated successfully");
        await expect(page).toHaveURL(
          new RegExp(`${valuesetsPath(facilityId)}(\\?|$)`),
        );
        await filterByStatus(page, "Active");
        const row = await searchValueSets(page, name);
        await expect(row).toHaveCount(1);
        await expect(row.getByText("Active", { exact: true })).toBeVisible();
      });
    });
  });

  test.describe("as a nurse", () => {
    test.use({ storageState: "tests/.auth/nurse.json" });

    test("a user without write permission gets View and a read-only preview", async ({
      page,
    }) => {
      const { name, slug } = uniqueValueSet("E2E Read Only VS");
      const id = await createFacilityValueSet({ facilityId, name, slug });
      await shareFacilityValueSet(id, [
        await facilityRootOrganizationId(facilityId),
      ]);

      await test.step("The list offers View but not Edit", async () => {
        await page.goto(valuesetsPath(facilityId));
        const row = await searchValueSets(page, name);
        await expect(row).toHaveCount(1);
        await expect(row.getByRole("link", { name: "Edit" })).toHaveCount(0);
        await row.getByRole("link", { name: "View" }).click();
      });

      await test.step("View opens a read-only preview", async () => {
        await expect(page).toHaveURL(`${valuesetsPath(facilityId)}/${id}/edit`);
        await expect(
          page.getByRole("heading", { name: "Preview ValueSet" }),
        ).toBeVisible();
        await expect(
          page.getByText("Read only", { exact: true }),
        ).toBeVisible();
        await expect(
          page.getByText("You do not have permission to edit this value set"),
        ).toBeVisible();
        await expect(page.getByRole("textbox", { name: "Name *" })).toHaveValue(
          name,
        );
        await expect(
          page.getByRole("textbox", { name: "Name *" }),
        ).toBeDisabled();
        await expect(
          page.getByRole("button", { name: "Save ValueSet" }),
        ).toHaveCount(0);
        await expect(
          page.getByRole("button", { name: "Add Rule" }).first(),
        ).toBeDisabled();
        // The departments field needs write access, so it is left out.
        await expect(page.getByText("Departments with access")).toHaveCount(0);
      });
    });
  });
});
