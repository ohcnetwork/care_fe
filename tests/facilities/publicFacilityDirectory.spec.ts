import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import {
  createFacility,
  governmentOrganizationIdByName,
} from "tests/helper/facilitySeed";
import { createRoleUser } from "tests/helper/roleUser";
import { createSchedule } from "tests/helper/scheduling";
import { expectToast } from "tests/helper/ui";

// Flow: "View a facility" (flows/facility/facility/view-facility.mdx), steps
// 6 and 7: the public facility directory, which a visitor uses without
// signing in. Each test creates its own facilities in the fixture district
// "Ernakulam", the first level of the directory's location filter.

/** Picks the district in the directory's location filter. */
async function pickDistrict(page: Page, name: string) {
  await page
    .getByRole("combobox")
    .filter({ hasText: "Select Location" })
    .click();
  await page.getByRole("option", { name, exact: true }).click();
}

const nameSearch = (page: Page) =>
  page.getByRole("textbox", { name: "Search by facility name" });

/** The directory card of a facility, found by its name heading. */
const directoryCard = (page: Page, name: string) =>
  page
    .locator('[data-slot="card"]')
    .filter({ has: page.getByRole("heading", { name, exact: true }) });

test.describe("Public facility directory", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("lists only public facilities and opens a public page", async ({
    page,
    request,
  }) => {
    test.fixme(
      true,
      "Written for the patient portal before its redesign (#17587): rework for the new pages",
    );
    const district = await governmentOrganizationIdByName(request, "Ernakulam");
    const prefix = `Directory ${faker.string.alphanumeric(8)}`;
    const publicFacility = await createFacility(request, {
      name: `${prefix} Public`,
      isPublic: true,
      geoOrganizationId: district,
      features: [1, 2], // CT Scan, Maternity Care
    });
    const privateFacility = await createFacility(request, {
      name: `${prefix} Private`,
      isPublic: false,
      geoOrganizationId: district,
    });
    // The public page lists the users who have a schedule at the facility.
    const doctor = await createRoleUser({
      role: "Doctor",
      facilityId: publicFacility.id,
    });
    await createSchedule(request, {
      facilityId: publicFacility.id,
      resourceId: doctor.id,
    });

    await test.step("Nothing is listed until a location is picked", async () => {
      await page.goto("/facilities");
      await expect(page.getByText("Select Location First")).toBeVisible();
    });

    await test.step("Only the public facility is listed", async () => {
      await pickDistrict(page, "Ernakulam");
      await nameSearch(page).fill(prefix);
      const card = directoryCard(page, publicFacility.name);
      await expect(card).toBeVisible();
      await expect(card).toContainText("Private Hospital");
      await expect(card).toContainText("12 Example Road");
      await expect(card).toContainText("CT Scan");
      await expect(card).toContainText("Maternity Care");
      await expect(directoryCard(page, privateFacility.name)).toHaveCount(0);
      await expect(
        page.getByRole("heading", { name: new RegExp(`^${prefix}`) }),
      ).toHaveCount(1);
    });

    await test.step("A name that matches nothing shows the empty state", async () => {
      await nameSearch(page).fill(`${prefix} nothing`);
      await expect(page.getByText("No facilities found")).toBeVisible();
      await expect(directoryCard(page, publicFacility.name)).toHaveCount(0);
    });

    await test.step("View Facility opens the public page", async () => {
      await nameSearch(page).fill(publicFacility.name);
      await directoryCard(page, publicFacility.name)
        .getByRole("link", { name: "View Facility" })
        .click();
      await expect(page).toHaveURL(
        new RegExp(`/facility/${publicFacility.id}$`),
      );
      await expect(
        page.getByRole("heading", { level: 1, name: publicFacility.name }),
      ).toBeVisible();
      await expect(page.getByText("12 Example Road")).toBeVisible();
      await expect(page.getByText("CT Scan", { exact: true })).toBeVisible();
      await expect(
        page.getByText("Maternity Care", { exact: true }),
      ).toBeVisible();
      await expect(page.getByText("E2E facility")).toBeVisible();
      const doctorCard = page.locator('[data-slot="card"]').filter({
        has: page.getByRole("heading", {
          name: `${doctor.firstName} ${doctor.lastName}`,
        }),
      });
      await expect(
        doctorCard.getByRole("button", { name: "Book Appointment" }),
      ).toBeVisible();
    });
  });

  test("a facility made private leaves the directory", async ({
    page,
    request,
    browser,
  }) => {
    test.fixme(
      true,
      "Written for the patient portal before its redesign (#17587): rework for the new pages",
    );
    const district = await governmentOrganizationIdByName(request, "Ernakulam");
    const facility = await createFacility(request, {
      name: `Directory ${faker.string.alphanumeric(8)} Visible`,
      isPublic: true,
      geoOrganizationId: district,
    });

    await page.goto("/facilities");
    await pickDistrict(page, "Ernakulam");
    await nameSearch(page).fill(facility.name);
    await expect(directoryCard(page, facility.name)).toBeVisible();

    await test.step("The admin clears Make this facility public", async () => {
      const context = await browser.newContext({
        storageState: "tests/.auth/user.json",
      });
      try {
        const admin = await context.newPage();
        await admin.goto(`/facility/${facility.id}/settings/general`);
        await admin
          .getByRole("button", { name: "Configurations", exact: true })
          .click();
        await admin
          .getByRole("menuitem", { name: "Edit Facility Details" })
          .click();
        const dialog = admin.getByRole("dialog", { name: "Edit Facility" });
        const isPublic = dialog.getByRole("checkbox", {
          name: "Make this facility public",
        });
        await expect(isPublic).toBeChecked();
        await isPublic.click();
        await expect(isPublic).not.toBeChecked();
        await dialog.getByRole("button", { name: "Update Facility" }).click();
        await expectToast(admin, "Facility updated successfully");
        await expect(dialog).toBeHidden();
      } finally {
        await context.close();
      }
    });

    await page.reload();
    await expect(nameSearch(page)).toHaveValue(facility.name);
    await expect(page.getByText("No facilities found")).toBeVisible();
    await expect(directoryCard(page, facility.name)).toHaveCount(0);
  });
});

test.describe("Public facility directory when signed in", () => {
  test.use({ storageState: "tests/.auth/user.json" });

  test("a signed-in user is sent home", async ({ page }) => {
    await test.step("Open the public facility directory", async () => {
      await page.goto("/facilities");
    });

    await test.step("The user lands on the home page instead", async () => {
      await expect(page).toHaveURL(/\/$/);
      await expect(page.getByRole("tab", { name: "Facilities" })).toBeVisible();
      await expect(page.getByText("Select Location First")).toHaveCount(0);
    });
  });
});
