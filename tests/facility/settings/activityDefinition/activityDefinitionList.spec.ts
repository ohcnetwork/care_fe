import { faker } from "@faker-js/faker";
import { expect, test } from "tests/test";

import {
  createActivityDefinition,
  createActivityDefinitionCategory,
  createActivityDefinitionViaApi,
  RESOURCE_CATEGORY_NAME,
  RESOURCE_CATEGORY_SLUG,
} from "tests/facility/settings/activityDefinition/activityDefinition";
import {
  clearFilter,
  selectFromFilterSelect,
  verifyTableBadges,
} from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

let facilityId: string;
let categorySlug: string;

test.beforeAll(() => {
  facilityId = getFacilityId();
  categorySlug = `f-${facilityId}-${RESOURCE_CATEGORY_SLUG}`;
});

test.describe("Activity Definition List", () => {
  const filters = [
    {
      label: "Status",
      choices: [
        { badge: "Draft", status: "draft" },
        { badge: "Active", status: "active" },
        { badge: "Retired", status: "retired" },
        { badge: "Unknown", status: "unknown" },
      ],
    },
    {
      label: "Category",
      choices: [
        { badge: "Laboratory", classification: "laboratory" },
        { badge: "Imaging", classification: "imaging" },
        { badge: "Procedure", classification: "surgical_procedure" },
        { badge: "Counselling", classification: "counselling" },
      ],
    },
  ] as const;

  for (const { label, choices } of filters) {
    test(`filters activity definitions by ${label}`, async ({ page }) => {
      const prefix = faker.string.alphanumeric(8);
      const category = await createActivityDefinitionCategory(
        facilityId,
        `E2E filters ${prefix}`,
      );
      for (const { badge, ...attributes } of choices) {
        await createActivityDefinitionViaApi(facilityId, {
          title: `${prefix} ${badge}`,
          category: category.slug,
          ...attributes,
        });
      }

      await page.goto(
        `/facility/${facilityId}/settings/activity_definitions/categories/${category.slug}`,
      );
      await clearFilter(page);
      const rows = page.locator(
        '[data-slot="table-body"] [data-slot="table-row"]',
      );
      await expect(rows).toHaveCount(choices.length);

      for (const { badge } of choices) {
        await test.step(`Show only ${badge}`, async () => {
          await selectFromFilterSelect(page, new RegExp(label, "i"), badge);
          await expect(rows).toHaveCount(1);
          await expect(rows).toContainText(`${prefix} ${badge}`);
          await verifyTableBadges(page, badge);
        });
      }
    });
  }

  test("should verify row content and navigation to view and edit pages", async ({
    page,
  }) => {
    const testAD = await createActivityDefinition(page, facilityId, false, {
      status: "Active",
      classification: "Laboratory",
    });

    await page.goto(
      `/facility/${facilityId}/settings/activity_definitions/categories/${testAD.categorySlug}`,
    );
    await clearFilter(page);
    await page
      .locator('[data-slot="table-body"]')
      .waitFor({ state: "visible" });

    const adRow = page.locator('[data-slot="table-row"]', {
      hasText: testAD.title,
    });

    await expect(adRow.getByText(testAD.title)).toBeVisible();
    if (testAD.description) {
      await expect(
        adRow.getByText(testAD.description, { exact: false }),
      ).toBeVisible();
    }

    const classificationBadge = adRow
      .locator('[data-slot="badge"]')
      .filter({ hasText: testAD.classification });
    await expect(classificationBadge).toBeVisible();

    const statusBadge = adRow
      .locator('[data-slot="badge"]')
      .filter({ hasText: testAD.status });
    await expect(statusBadge).toBeVisible();

    await expect(adRow.getByText(/service request/i)).toBeVisible();

    await adRow.locator('[data-slot="button"]', { hasText: "View" }).click();
    await expect(page).toHaveURL(
      `/facility/${facilityId}/settings/activity_definitions/f-${facilityId}-${testAD.slug}`,
    );

    await page.goBack();
    await expect(adRow).toBeVisible();

    await adRow.locator('[data-slot="button"]', { hasText: "Edit" }).click();
    await expect(page).toHaveURL(
      `/facility/${facilityId}/settings/activity_definitions/f-${facilityId}-${testAD.slug}/edit`,
    );
  });

  test("should navigate to create page when clicking add activity definition button", async ({
    page,
  }) => {
    await page.goto(
      `/facility/${facilityId}/settings/activity_definitions/categories/${categorySlug}`,
    );

    await page
      .getByRole("button", { name: /add activity definition/i })
      .click();

    await expect(page).toHaveURL(
      `/facility/${facilityId}/settings/activity_definitions/categories/${categorySlug}/new`,
    );
  });

  test("should navigate via breadcrumbs", async ({ page }) => {
    await page.goto(
      `/facility/${facilityId}/settings/activity_definitions/categories/${categorySlug}`,
    );

    // The app header renders its own breadcrumb; scope to the page's
    // resource-category breadcrumb.
    const breadcrumb = page
      .locator('[data-slot="breadcrumb"]')
      .filter({ hasText: RESOURCE_CATEGORY_NAME });

    const resourceCategoryElement = breadcrumb.locator(
      'span[data-slot="breadcrumb-page"]',
    );
    await expect(resourceCategoryElement).toHaveText(RESOURCE_CATEGORY_NAME);
    await expect(resourceCategoryElement).toHaveAttribute(
      "aria-disabled",
      "true",
    );

    const activityDefinitionLink = breadcrumb.locator(
      '[data-slot="breadcrumb-link"]',
    );
    await expect(activityDefinitionLink).toContainText(/activity definition/i);
    await activityDefinitionLink.click();

    await expect(page).toHaveURL(
      `/facility/${facilityId}/settings/activity_definitions`,
    );
  });

  test("should show existing activity definition when searching", async ({
    page,
  }) => {
    const testAD = await createActivityDefinition(page, facilityId, false, {
      status: "Active",
      classification: "Laboratory",
    });

    await page.goto(
      `/facility/${facilityId}/settings/activity_definitions/categories/${testAD.categorySlug}`,
    );
    await clearFilter(page);
    await page
      .locator('[data-slot="table-body"]')
      .waitFor({ state: "visible" });

    const searchInput = page.getByPlaceholder(/search activity definition/i);
    await searchInput.fill(testAD.title);

    await expect(
      page.locator('[data-slot="table-row"]', { hasText: testAD.title }),
    ).toBeVisible();

    await searchInput.clear();
    await searchInput.fill(faker.string.uuid());

    await expect(
      page.locator('[data-slot="table-row"]', { hasText: testAD.title }),
    ).toBeHidden();
    await expect(page.getByText(/no activity definition found/i)).toBeVisible();

    await searchInput.clear();

    await expect(
      page.locator('[data-slot="table-row"]', { hasText: testAD.title }),
    ).toBeVisible();
  });

  test("a parent category offers no Add Activity Definition; a Draft is hidden until Status = Draft", async ({
    page,
  }) => {
    const token = faker.string.alphanumeric(8);
    const parent = await createActivityDefinitionCategory(
      facilityId,
      `E2E AD parent ${token}`,
    );
    const child = await createActivityDefinitionCategory(
      facilityId,
      `E2E AD child ${token}`,
      parent.slug,
    );
    const draft = await createActivityDefinitionViaApi(facilityId, {
      title: `E2E Draft AD ${token}`,
      category: child.slug,
      status: "draft",
    });
    const addDefinition = page.getByRole("button", {
      name: "Add Activity Definition",
    });

    await test.step("The parent lists its subcategory and offers no Add Activity Definition", async () => {
      await page.goto(
        `/facility/${facilityId}/settings/activity_definitions/categories/${parent.slug}`,
      );
      const childCard = page
        .locator('[data-slot="card"]')
        .filter({ has: page.getByRole("heading", { name: child.title }) });
      await expect(childCard).toBeVisible();
      // The breadcrumb renders once the category has loaded; until then the
      // button is hidden anyway.
      await expect(
        page
          .locator('[data-slot="breadcrumb"]')
          .filter({ hasText: parent.title }),
      ).toBeVisible();
      await expect(addDefinition).toBeHidden();
      await childCard.click();
    });

    await test.step("The subcategory offers Add Activity Definition and hides the Draft by default", async () => {
      await expect(page).toHaveURL(
        new RegExp(`/categories/${child.slug}\\?status=active$`),
      );
      const breadcrumb = page
        .locator('[data-slot="breadcrumb"]')
        .filter({ hasText: child.title });
      await expect(breadcrumb).toContainText(parent.title);
      await expect(addDefinition).toBeVisible();
      await expect(
        page.getByText("No activity definition found"),
      ).toBeVisible();
      await expect(
        page.locator('[data-slot="table-row"]', { hasText: draft.title }),
      ).toHaveCount(0);
    });

    await test.step("Status = Draft lists it", async () => {
      await selectFromFilterSelect(page, /status/i, "^draft$");
      await expect(page).toHaveURL(/status=draft/);
      const row = page.locator('[data-slot="table-row"]', {
        hasText: draft.title,
      });
      await expect(row).toBeVisible();
      await expect(
        row.locator('[data-slot="badge"]').filter({ hasText: "Draft" }),
      ).toBeVisible();
    });
  });
});
