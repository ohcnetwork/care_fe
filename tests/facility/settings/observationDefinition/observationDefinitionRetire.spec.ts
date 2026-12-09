import { expect, test } from "@playwright/test";

import {
  createObservationDefinition,
  findDefinitionRow,
  observationDefinitionListPath,
  openDefinitionDetail,
  type SeededObservationDefinition,
} from "tests/helper/observationDefinition";
import { waitForApiList } from "tests/helper/searchParams";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

/**
 * The Delete action on
 * `/facility/:facilityId/settings/observation_definitions/:observationSlug`.
 *
 * It does not delete: `ObservationDefinitionView` sends a PUT that sets
 * `status: "retired"`, and the list requests `status=active` by default, so a
 * retired definition drops out of the default view but is still reachable
 * under the Retired filter.
 */
test.describe("Observation definition retire", () => {
  let facilityId: string;
  let definition: SeededObservationDefinition;

  test.beforeEach(async ({ page }) => {
    facilityId = getFacilityId();
    definition = await createObservationDefinition(page, facilityId);
    await openDefinitionDetail(page, facilityId, definition.title);
  });

  test("retires a definition and drops it out of the active list", async ({
    page,
  }) => {
    await test.step("Open the confirm dialog from the detail page", async () => {
      await page.getByRole("button", { name: "Delete", exact: true }).click();

      const dialog = page.getByRole("alertdialog");
      await expect(
        dialog.getByText("Delete Observation Definition"),
      ).toBeVisible();
      await expect(
        dialog.getByText(
          `Are you sure you want to delete ${definition.title}?`,
        ),
      ).toBeVisible();
    });

    await test.step("Confirm and verify the retire request, toast and redirect", async () => {
      const retired = page.waitForResponse(
        (response) =>
          response.request().method() === "PUT" &&
          new URL(response.url()).pathname.includes("/observation_definition/"),
      );
      await page
        .getByRole("alertdialog")
        .getByRole("button", { name: /^Confirm/ })
        .click();
      expect((await retired).status()).toBe(200);

      await expectToast(page, "Definition deleted successfully");
      await expect(page).toHaveURL(/\/observation_definitions(\?|$)/);
    });

    await test.step("Verify it is gone from the active list", async () => {
      const search = page.getByPlaceholder("Search definitions");
      const listed = waitForApiList(
        page,
        "/observation_definition/",
        (params) =>
          params.get("title") === definition.title &&
          params.get("status") === "active",
      );
      await search.fill(definition.title);
      await listed;

      await expect(
        page.getByRole("row").filter({ hasText: definition.title }),
      ).toHaveCount(0);
      await expect(
        page.getByText("No observation definitions found"),
      ).toBeVisible();
    });

    await test.step("Verify it is listed under the Retired filter", async () => {
      await page.goto(
        `${observationDefinitionListPath(facilityId)}?status=retired`,
      );
      const row = await findDefinitionRow(page, definition.title);
      await expect(row).toContainText("Retired");
    });

    await test.step("Verify the detail page hides Delete once retired", async () => {
      await page
        .getByRole("row")
        .filter({ hasText: definition.title })
        .getByRole("link", { name: "View" })
        .click();

      await expect(
        page.getByRole("heading", { level: 1, name: definition.title }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Delete", exact: true }),
      ).toHaveCount(0);
      await expect(page.getByRole("link", { name: "Edit" })).toBeVisible();
    });
  });

  test("keeps the definition when the confirm dialog is cancelled", async ({
    page,
  }) => {
    await test.step("Open the dialog and cancel it", async () => {
      await page.getByRole("button", { name: "Delete", exact: true }).click();

      const dialog = page.getByRole("alertdialog");
      await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(dialog).toHaveCount(0);
    });

    await test.step("Verify the detail page is unchanged", async () => {
      await expect(
        page.getByRole("heading", { level: 1, name: definition.title }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Delete", exact: true }),
      ).toBeVisible();
    });

    await test.step("Verify it is still in the active list", async () => {
      await page.goto(observationDefinitionListPath(facilityId));
      const row = await findDefinitionRow(page, definition.title);
      await expect(row).toContainText("Active");
    });
  });
});
