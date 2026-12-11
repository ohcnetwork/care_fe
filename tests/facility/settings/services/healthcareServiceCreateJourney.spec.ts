import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import { getFieldErrorMessage } from "tests/helper/error";
import { atPath, expectHistoryIndex } from "tests/helper/history";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

// "Pharmacy" is a backend fixture location; tests/setup/locationInventory.setup.ts
// fails if it is missing, so it is safe to search for by name here.
const FIXTURE_LOCATION = "Pharmacy";

test.describe("Healthcare Service Create", () => {
  let facilityId: string;
  let listPath: string;

  test.beforeEach(async ({ page }) => {
    facilityId = getFacilityId();
    listPath = `/facility/${facilityId}/settings/healthcare_services`;
    await page.goto(listPath);
  });

  async function openCreateForm(page: Page) {
    await page
      .getByRole("link", { name: "Add Healthcare Service", exact: true })
      .click();
    await expect(page).toHaveURL(`${listPath}/new`);
    await expect(
      page.getByRole("heading", { name: "Create Healthcare Service" }),
    ).toBeVisible();
  }

  function locationsTrigger(page: Page) {
    return page.getByRole("combobox").filter({ hasText: "Select locations" });
  }

  async function pickFixtureLocation(page: Page) {
    await locationsTrigger(page).click();

    const search = page.getByRole("textbox", { name: "Search locations..." });
    await expect(search).toBeVisible();
    await search.fill(FIXTURE_LOCATION);

    // The add control is icon-only but carries aria-label `Select <name>`.
    await page
      .getByRole("button", { name: `Select ${FIXTURE_LOCATION}`, exact: true })
      .click();

    // The picker is a multi-select and stays open; close it so the selected
    // card below the trigger is the only place the name is rendered.
    await page.keyboard.press("Escape");
    await expect(search).toBeHidden();
  }

  function locationsError(page: Page) {
    return page
      .locator('[data-slot="form-message"]')
      .filter({ hasText: "At least one location is required" });
  }

  test("keeps Create disabled until the form is touched", async ({ page }) => {
    await openCreateForm(page);

    const createButton = page.getByRole("button", {
      name: "Create",
      exact: true,
    });

    await test.step("Create is disabled on an untouched form", async () => {
      // The submit is gated on form.formState.isDirty, not on validity.
      await expect(createButton).toBeDisabled();
    });

    await test.step("Typing a name enables Create", async () => {
      await page
        .getByRole("textbox", { name: "Name" })
        .fill(faker.lorem.word());
      await expect(createButton).toBeEnabled();
    });
  });

  test("rejects a service submitted without a location", async ({ page }) => {
    await openCreateForm(page);

    await test.step("Submit with a name but no location", async () => {
      await page
        .getByRole("textbox", { name: "Name" })
        .fill(faker.commerce.productName());
      await page.getByRole("button", { name: "Create", exact: true }).click();
    });

    await test.step("The locations field reports the error", async () => {
      await expect(locationsError(page)).toBeVisible();
      await expect(locationsError(page)).toHaveText(
        "At least one location is required",
      );
      await expect(page).toHaveURL(`${listPath}/new`);
    });
  });

  test("rejects a service submitted without a name", async ({ page }) => {
    await openCreateForm(page);

    await test.step("Pick a location but leave the name empty", async () => {
      await pickFixtureLocation(page);
      await page.getByRole("button", { name: "Create", exact: true }).click();
    });

    await test.step("The name field reports the error", async () => {
      const nameInput = page.getByRole("textbox", { name: "Name" });
      await expect(getFieldErrorMessage(nameInput)).toHaveText(
        "Name is required",
      );
      await expect(locationsError(page)).toHaveCount(0);
      await expect(page).toHaveURL(`${listPath}/new`);
    });
  });

  test("creates a healthcare service and lands back on the list", async ({
    page,
  }) => {
    const serviceName = `${faker.commerce.productName()} ${Date.now()}`;
    const extraDetails = faker.lorem.sentence();

    await openCreateForm(page);
    // Opening the form from the list is a push, so the list sits at index 0.
    await expectHistoryIndex(page, 1);

    await test.step("Fill the create form", async () => {
      await page.getByRole("textbox", { name: "Name" }).fill(serviceName);

      await page
        .getByRole("combobox")
        .filter({ hasText: "Select Internal Type" })
        .click();
      // "Scheduling" deliberately differs from the fixture location name, so
      // later assertions on the location cannot match the select's value.
      await page.getByRole("option", { name: "Scheduling" }).click();

      await page
        .getByRole("textbox", { name: "Extra Details" })
        .fill(extraDetails);

      await pickFixtureLocation(page);
      // The trigger counts the picks; the picker itself is closed by now.
      await expect(
        page.getByRole("combobox").filter({ hasText: "items selected" }),
      ).toContainText("1");
    });

    await test.step("Submit and verify the service was created", async () => {
      const created = page.waitForResponse(
        (response) =>
          response.request().method() === "POST" &&
          new URL(response.url()).pathname ===
            `/api/v1/facility/${facilityId}/healthcare_service/`,
      );

      await page.getByRole("button", { name: "Create", exact: true }).click();

      expect((await created).ok()).toBe(true);
      await expectToast(page, "Healthcare service created successfully");
    });

    await test.step("The redirect replaces the form in history", async () => {
      await expect(page).toHaveURL(atPath(listPath));
      await expect(
        page.getByRole("heading", { name: "Healthcare Services" }),
      ).toBeVisible();
      // navigate({ replace: true }) keeps the index a push would have raised.
      await expectHistoryIndex(page, 1);
    });

    await test.step("The new service is listed with its details", async () => {
      await page
        .getByRole("textbox", {
          name: "Search healthcare services...",
          exact: true,
        })
        .fill(serviceName);

      const serviceLink = page.getByRole("link", { name: serviceName });
      await expect(serviceLink).toBeVisible();
      await expect(serviceLink).toContainText(extraDetails);
    });

    await test.step("The service survives a reload", async () => {
      await page.reload();
      await expect(page.getByRole("link", { name: serviceName })).toBeVisible();
    });
  });
});
