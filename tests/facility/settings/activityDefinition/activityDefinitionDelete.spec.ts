import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";

import {
  activityDefinitionUrl,
  createActivityDefinition,
  createActivityDefinitionCategory,
  createActivityDefinitionViaApi,
  getActivityDefinitionViaApi,
  openActivityDefinitionPicker,
  searchActivityDefinitionPicker,
} from "tests/facility/settings/activityDefinition/activityDefinition";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { applyTableFilter, expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

/**
 * Retiring (Delete) and reactivating an activity definition. Docs:
 * flows/definitions/activity-definition/update-or-retire-activity-definition.mdx.
 */

test.use({ storageState: "tests/.auth/user.json" });

let facilityId: string;

test.beforeAll(() => {
  facilityId = getFacilityId();
});

/** The status badge next to the title on the detail page. */
function statusBadge(page: Page, title: string) {
  return page
    .getByRole("heading", { name: title, level: 1 })
    .locator("..")
    .locator('[data-slot="badge"]');
}

test.describe("activity definition deletion", () => {
  test("should delete activity definition", async ({ page }) => {
    const createdAD = await createActivityDefinition(page, facilityId, false, {
      status: "Active",
    });
    // Register response waiter BEFORE navigation to ensure we catch the API response
    const detailApiResponse = page.waitForResponse(
      (resp) =>
        resp
          .url()
          .includes(`/activity_definition/f-${facilityId}-${createdAD.slug}`) &&
        resp.request().method() === "GET" &&
        resp.ok(),
    );
    await page.goto(
      `/facility/${facilityId}/settings/activity_definitions/f-${facilityId}-${createdAD.slug}`,
    );
    await detailApiResponse;

    await expect(
      page.getByRole("heading", { name: createdAD.title }),
    ).toBeVisible();

    const deleteButton = page.getByRole("button", { name: /delete/i });
    await expect(deleteButton).toBeVisible();
    await deleteButton.click();

    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByText(/are you sure you want to delete/i),
    ).toBeVisible();

    await dialog.getByRole("button", { name: /confirm/i }).click();

    await expectToast(page, /definition deleted successfully/i);

    await expect(page).toHaveURL(
      `/facility/${facilityId}/settings/activity_definitions`,
    );

    await page.goto(
      `/facility/${facilityId}/settings/activity_definitions/f-${facilityId}-${createdAD.slug}`,
    );

    await expect(statusBadge(page, createdAD.title)).toHaveText("Retired");
  });

  test("retiring hides Delete and drops it from the list and the order picker; reactivating restores both", async ({
    page,
  }) => {
    const token = faker.string.alpha(10).toLowerCase();
    const category = await createActivityDefinitionCategory(
      facilityId,
      `E2E AD category ${token}`,
    );
    const [definition, sibling] = await Promise.all([
      createActivityDefinitionViaApi(facilityId, {
        title: `E2E Retire ${token}`,
        category: category.slug,
      }),
      // Always offered: proves the picker search has rendered.
      createActivityDefinitionViaApi(facilityId, {
        title: `E2E Sibling ${token}`,
        category: category.slug,
      }),
    ]);
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId);
    const categoryUrl = `/facility/${facilityId}/settings/activity_definitions/categories/${category.slug}`;
    const detailUrl = activityDefinitionUrl(facilityId, definition.slug);

    /** Asserts whether the order picker offers the definition. */
    const expectOffered = async (offered: boolean) => {
      await openActivityDefinitionPicker(
        page,
        facilityId,
        patientId,
        encounterId,
      );
      const tree = await searchActivityDefinitionPicker(page, token);
      await expect(
        tree.getByRole("checkbox", { name: sibling.title, exact: true }),
      ).toBeVisible();
      await expect(
        tree.getByRole("checkbox", { name: definition.title, exact: true }),
      ).toHaveCount(offered ? 1 : 0);
    };

    await test.step("Delete retires the definition", async () => {
      await page.goto(detailUrl);
      await expect(statusBadge(page, definition.title)).toHaveText("Active");
      await page.getByRole("button", { name: "Delete" }).click();
      const dialog = page.getByRole("alertdialog", {
        name: "Delete Activity Definition",
      });
      await expect(
        dialog.getByText(
          `Are you sure you want to delete ${definition.title}?`,
        ),
      ).toBeVisible();
      await dialog.getByRole("button", { name: "Confirm" }).click();
      await expectToast(page, "Definition deleted successfully");
      await expect(page).toHaveURL(
        `/facility/${facilityId}/settings/activity_definitions`,
      );
    });

    await test.step("A retired definition shows Retired and offers no Delete", async () => {
      await page.goto(detailUrl);
      await expect(statusBadge(page, definition.title)).toHaveText("Retired");
      await expect(page.getByRole("link", { name: "Edit" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Delete" })).toHaveCount(0);
      expect(
        (await getActivityDefinitionViaApi(facilityId, definition.slug)).status,
      ).toBe("retired");
    });

    await test.step("It is listed only under Status = Retired", async () => {
      await page.goto(categoryUrl);
      const rows = page.locator('[data-slot="table-row"]');
      await expect(rows.filter({ hasText: sibling.title })).toBeVisible();
      await expect(rows.filter({ hasText: definition.title })).toHaveCount(0);
      await applyTableFilter(page, categoryUrl, /status/i, "Retired");
      await expect(rows.filter({ hasText: definition.title })).toBeVisible();
      await expect(rows.filter({ hasText: sibling.title })).toHaveCount(0);
    });

    await test.step("The order picker does not offer it", async () => {
      await expectOffered(false);
    });

    await test.step("Edit sets it back to Active", async () => {
      await page.goto(detailUrl);
      await page.getByRole("link", { name: "Edit" }).click();
      await expect(
        page.getByRole("heading", { name: "Edit Activity Definition" }),
      ).toBeVisible();
      await expect(page.getByLabel(/^status$/i)).toHaveText("Retired");
      await page.getByLabel(/^status$/i).click();
      await page.getByRole("option", { name: "Active", exact: true }).click();
      await page.getByRole("button", { name: "Save" }).click();
      await expectToast(page, "Activity definition updated successfully");
      await expect(page).toHaveURL(detailUrl);
      await expect(statusBadge(page, definition.title)).toHaveText("Active");
      await expect(page.getByRole("button", { name: "Delete" })).toBeVisible();
    });

    await test.step("The default list and the order picker offer it again", async () => {
      await page.goto(categoryUrl);
      await expect(
        page
          .locator('[data-slot="table-row"]')
          .filter({ hasText: definition.title }),
      ).toBeVisible();
      await expectOffered(true);
    });
  });
});
