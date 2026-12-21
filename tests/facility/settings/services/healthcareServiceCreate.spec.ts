import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import { selectDepartment } from "tests/helper/departmentSelect";
import { getFieldErrorMessage } from "tests/helper/error";
import { createDepartment, createLocation } from "tests/helper/facilitySeed";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import {
  internalTypeSelect,
  linkCard,
  locationOption,
  openLocationPicker,
  pickServiceLocation,
  selectInternalType,
  selectServiceIcon,
  selectedLocationCard,
  selectedLocationCards,
  serviceIcon,
  servicePaths,
} from "./serviceForm";

test.use({ storageState: "tests/.auth/user.json" });

// Create a healthcare service
// (flows/facility/healthcare-service/create-healthcare-service.mdx).
// "Name is required" and "At least one location is required" are hard-coded
// English zod messages (HealthcareServiceForm.tsx), not en.json strings.

test.describe("Healthcare Service Create", () => {
  let facilityId: string;
  let paths: ReturnType<typeof servicePaths>;

  test.beforeEach(() => {
    facilityId = getFacilityId();
    paths = servicePaths(facilityId);
  });

  test("should reject whitespace-only input in required text fields", async ({
    page,
  }) => {
    await page.goto(paths.new);
    const nameInput = page.getByRole("textbox", { name: "Name" });
    await nameInput.fill("   ");

    await page.getByRole("button", { name: "Create" }).click();

    const errorMessage = getFieldErrorMessage(nameInput);
    await expect(errorMessage).toBeVisible();
    await expect(errorMessage).toHaveText("Name is required");
  });

  test("creates a service with type, details, two locations, a managing department and an icon", async ({
    page,
    request,
  }) => {
    const suffix = faker.string.alphanumeric(8);
    const name = `Lab service ${suffix}`;
    const details = `Blood tests and cultures ${suffix}`;
    const [first, second] = [
      await createLocation(request, facilityId, {
        name: `Service room A ${suffix}`,
      }),
      await createLocation(request, facilityId, {
        name: `Service room B ${suffix}`,
      }),
    ];
    const department = await createDepartment(request, facilityId, {
      name: `Service dept ${suffix}`,
    });

    await test.step("Fill the form", async () => {
      await page.goto(paths.list);
      await page.getByRole("link", { name: "Add Healthcare Service" }).click();
      await expect(
        page.getByRole("heading", { name: "Create Healthcare Service" }),
      ).toBeVisible();
      await expect(page.getByRole("button", { name: "Create" })).toBeDisabled();
      await page.getByRole("textbox", { name: "Name" }).fill(name);
      await selectInternalType(page, "Lab");
      await page.getByRole("textbox", { name: "Extra Details" }).fill(details);
      await pickServiceLocation(page, first.name);
      await pickServiceLocation(page, second.name);
      await expect(selectedLocationCards(page)).toHaveCount(2);
      await expect(selectedLocationCard(page, first.name)).toBeVisible();
      await expect(selectedLocationCard(page, second.name)).toBeVisible();
      await selectDepartment(page, page, department.name);
      await selectServiceIcon(page, "microscope");
    });

    await test.step("Create shows the new card in the list", async () => {
      await page.getByRole("button", { name: "Create" }).click();
      await expectToast(page, "Healthcare service created successfully");
      await expect(page).toHaveURL(new RegExp(`${paths.list}$`));
      await page
        .getByRole("textbox", { name: "Search healthcare services..." })
        .fill(name);
      const card = linkCard(page, name);
      await expect(card).toHaveCount(1);
      await expect(card).toContainText(details);
      await expect(card).toContainText("View Details");
      await expect(serviceIcon(card, "microscope")).toBeVisible();
    });

    await test.step("The details page lists both locations and the department", async () => {
      await linkCard(page, name).click();
      await expect(
        page.getByRole("heading", { name: "Healthcare Service Details" }),
      ).toBeVisible();
      await expect(page.getByText(name, { exact: true })).toBeVisible();
      await expect(page.getByText(details, { exact: true })).toBeVisible();
      for (const location of [first, second]) {
        await expect(
          page.getByRole("link", { name: location.name }),
        ).toHaveAttribute(
          "href",
          `/facility/${facilityId}/locations/${location.id}/medication_requests`,
        );
      }
      await expect(
        page.getByRole("heading", { name: "Managing Organization" }),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: department.name, exact: true }),
      ).toBeVisible();
    });

    await test.step("Edit shows the saved Internal Type and icon", async () => {
      await page.getByRole("link", { name: "Edit", exact: true }).click();
      await expect(
        page.getByRole("heading", { name: "Edit Healthcare Service" }),
      ).toBeVisible();
      await expect(page.getByRole("textbox", { name: "Name" })).toHaveValue(
        name,
      );
      await expect(internalTypeSelect(page)).toHaveText("Lab");
      await expect(
        page.getByRole("combobox").filter({ hasText: /^microscope$/ }),
      ).toBeVisible();
      await expect(selectedLocationCards(page)).toHaveCount(2);
      await expect(
        page.getByRole("button", { name: department.name }),
      ).toBeVisible();
    });
  });

  test("needs at least one location; the picker offers no beds", async ({
    page,
    request,
  }) => {
    const suffix = faker.string.alphanumeric(8);
    const ward = await createLocation(request, facilityId, {
      name: `Service ward ${suffix}`,
      form: "wa",
    });
    const bed = await createLocation(request, facilityId, {
      name: `Service bed ${suffix}`,
      form: "bd",
      parent: ward.id,
    });
    let posts = 0;
    page.on("request", (sent) => {
      if (
        sent.method() === "POST" &&
        new URL(sent.url()).pathname.endsWith("/healthcare_service/")
      )
        posts += 1;
    });

    await test.step("Create without a location is refused", async () => {
      await page.goto(paths.new);
      await page
        .getByRole("textbox", { name: "Name" })
        .fill(`No location ${suffix}`);
      await page.getByRole("button", { name: "Create" }).click();
      await expect(
        page.getByText("At least one location is required", { exact: true }),
      ).toBeVisible();
      await expect(page).toHaveURL(new RegExp(`${paths.new}$`));
      expect(posts).toBe(0);
    });

    await test.step("The location picker offers the ward but not its bed", async () => {
      const search = await openLocationPicker(page);
      await search.fill(bed.name);
      await expect(page.getByText("No Results Found")).toBeVisible();
      await expect(locationOption(page, bed.name)).toHaveCount(0);
      await search.fill(ward.name);
      await expect(locationOption(page, ward.name)).toBeVisible();
    });
  });
});

test.describe("Healthcare Service Create as Staff", () => {
  test.use({ storageState: "tests/.auth/staff.json" });

  test("staff cannot create a service", async ({ page, request }) => {
    const facilityId = getFacilityId();
    const paths = servicePaths(facilityId);
    const suffix = faker.string.alphanumeric(8);
    const name = `Staff service ${suffix}`;
    const location = await createLocation(request, facilityId, {
      name: `Staff room ${suffix}`,
    });

    await test.step("Fill the service form", async () => {
      await page.goto(paths.new);
      await page.getByRole("textbox", { name: "Name" }).fill(name);
      await pickServiceLocation(page, location.name);
    });

    await test.step("Create is refused", async () => {
      const created = page.waitForResponse(
        (response) =>
          response.request().method() === "POST" &&
          new URL(response.url()).pathname.endsWith("/healthcare_service/"),
      );
      await page.getByRole("button", { name: "Create" }).click();
      expect((await created).status()).toBe(403);
      await expectToast(page, "Access Denied to Healthcare Service");
      await expect(page).toHaveURL(new RegExp(`${paths.new}$`));
    });

    await test.step("The service is not listed", async () => {
      await page.goto(paths.list);
      await page
        .getByRole("textbox", { name: "Search healthcare services..." })
        .fill(name);
      await expect(
        page.getByText("No healthcare services found"),
      ).toBeVisible();
    });
  });
});
