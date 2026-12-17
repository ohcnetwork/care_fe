import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";

import {
  createActivityDefinition,
  createActivityDefinitionCategory,
  createActivityDefinitionViaApi,
  fillRequiredActivityDefinitionFields,
  findActivityDefinitions,
  newActivityDefinitionUrl,
  RESOURCE_CATEGORY_SLUG,
  uniqueSlugValue,
} from "tests/facility/settings/activityDefinition/activityDefinition";
import { getFieldErrorMessage } from "tests/helper/error";
import { expectToast, getCardByTitle } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

let facilityId: string;

test.beforeAll(() => {
  facilityId = getFacilityId();
});

test.describe("activity definition form", () => {
  test("should show validation errors when trying to save without required fields", async ({
    page,
  }) => {
    await page.goto(
      `/facility/${facilityId}/settings/activity_definitions/categories/f-${facilityId}-${RESOURCE_CATEGORY_SLUG}/new`,
    );

    await page.getByRole("button", { name: "Create" }).click();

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
      getFieldErrorMessage(page.getByRole("textbox", { name: "Usage *" })),
    ).toBeVisible();

    await expect(
      getFieldErrorMessage(page.getByRole("combobox", { name: "Category *" })),
    ).toBeVisible();

    await expect(
      getFieldErrorMessage(page.getByRole("combobox", { name: "Code *" })),
    ).toBeVisible();

    const slugInput = page.getByRole("textbox", { name: "Slug *" });
    await slugInput.click();
    await slugInput.fill("abc");
    await expect(getFieldErrorMessage(slugInput)).toContainText(
      /at least 5.*at most 50/i,
    );
  });

  test("should reject whitespace-only input in required text fields", async ({
    page,
  }) => {
    await page.goto(
      `/facility/${facilityId}/settings/activity_definitions/categories/f-${facilityId}-${RESOURCE_CATEGORY_SLUG}/new`,
    );

    const whitespace = "   ";
    const fields = ["Title *", "Description *", "Usage *"];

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

  test("should create activity definition with required fields", async ({
    page,
  }) => {
    const createdData = await createActivityDefinition(page, facilityId);

    await page.goto(
      `/facility/${facilityId}/settings/activity_definitions/f-${facilityId}-${createdData.slug}`,
    );

    // Verify details
    await expect(
      page.getByRole("heading", { name: createdData.title }),
    ).toBeVisible();

    await expect(
      page.getByText(createdData.status, { exact: true }),
    ).toBeVisible();

    const overviewCard = page.locator('[data-slot="card"]').filter({
      has: page.locator('[data-slot="card-title"]', { hasText: "Overview" }),
    });
    await expect(
      overviewCard.getByText(createdData.resourceCategoryName),
    ).toBeVisible();
    await expect(overviewCard.getByText(createdData.description)).toBeVisible();
    await expect(overviewCard.getByText(createdData.usage)).toBeVisible();

    const technicalDetailsCard = page.locator('[data-slot="card"]').filter({
      has: page.locator('[data-slot="card-title"]', {
        hasText: "Technical Details",
      }),
    });
    await expect(
      technicalDetailsCard.getByText("Service Request"),
    ).toBeVisible();
  });

  test("should create activity definition with all fields", async ({
    page,
  }) => {
    const createdData = await createActivityDefinition(page, facilityId, true);

    await page.goto(
      `/facility/${facilityId}/settings/activity_definitions/f-${facilityId}-${createdData.slug}`,
    );

    // Verify details
    await expect(
      page.getByRole("heading", { name: createdData.title }),
    ).toBeVisible();
    await expect(
      page.getByText(createdData.status, { exact: true }),
    ).toBeVisible();

    const overviewCard = getCardByTitle(page, "Overview");
    await expect(
      overviewCard.getByText(createdData.resourceCategoryName),
    ).toBeVisible();
    await expect(overviewCard.getByText(createdData.description)).toBeVisible();
    await expect(overviewCard.getByText(createdData.usage)).toBeVisible();

    const technicalDetailsCard = getCardByTitle(page, "Technical Details");
    await expect(
      technicalDetailsCard.getByText("Service Request"),
    ).toBeVisible();
    await expect(
      technicalDetailsCard.getByText(createdData.code),
    ).toBeVisible();
    await expect(
      technicalDetailsCard.getByText(createdData.bodySite!),
    ).toBeVisible();

    await expect(
      getCardByTitle(page, "Specimen Requirements")
        .getByText(createdData.specimen!)
        .first(),
    ).toBeVisible();

    await expect(
      getCardByTitle(page, "Observation Result Requirements")
        .getByText(createdData.observation!)
        .first(),
    ).toBeVisible();

    await expect(
      getCardByTitle(page, "Charge Item Definitions")
        .getByText(createdData.chargeItem!)
        .first(),
    ).toBeVisible();

    await expect(
      getCardByTitle(page, "Healthcare Service").getByText(
        createdData.healthcareService!,
      ),
    ).toBeVisible();

    await expect(
      getCardByTitle(page, "Locations").getByText(createdData.location!),
    ).toBeVisible();

    await expect(
      getCardByTitle(page, "Diagnostic Report").getByText(
        createdData.diagnosticReportCode!,
      ),
    ).toBeVisible();

    await expect(
      getCardByTitle(page, "Derived From").getByText(
        createdData.derivedFromUri!,
      ),
    ).toBeVisible();
  });

  test("rejects a duplicate slug and keeps the form open", async ({ page }) => {
    const category = await createActivityDefinitionCategory(
      facilityId,
      `E2E AD category ${faker.string.alphanumeric(8)}`,
    );
    const slugValue = uniqueSlugValue("e2e-dup");
    const existing = await createActivityDefinitionViaApi(facilityId, {
      title: `E2E Existing AD ${faker.string.alphanumeric(8)}`,
      category: category.slug,
      slugValue,
    });

    const data =
      await test.step("Create with the slug of an existing definition", async () => {
        await page.goto(newActivityDefinitionUrl(facilityId, category.slug));
        const filled = await fillRequiredActivityDefinitionFields(page, {
          slug: slugValue,
        });
        await page.getByRole("button", { name: /^create$/i }).click();
        return filled;
      });

    await test.step("Create is refused and the form stays open", async () => {
      await expectToast(
        page,
        "Activity Definition with this slug already exists.",
      );
      await expect(page).toHaveURL(
        newActivityDefinitionUrl(facilityId, category.slug),
      );
      await expect(page.getByLabel(/title.*\*/i)).toHaveValue(data.title);
    });

    await test.step("Only the existing definition has the slug", async () => {
      expect(await findActivityDefinitions(facilityId, data.title)).toEqual([]);
      const sameSlug = await findActivityDefinitions(
        facilityId,
        existing.title,
      );
      expect(sameSlug.map(({ slug }) => slug)).toEqual([existing.slug]);
    });
  });
});
