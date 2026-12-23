import { expect, type Page, test } from "@playwright/test";
import {
  departmentCards,
  departmentTrigger,
  selectDepartment,
} from "tests/helper/departmentSelect";
import {
  createDepartment,
  linkLocationToDepartment,
} from "tests/helper/facilitySeed";
import { createLocation } from "tests/helper/locations";
import { createRoleUser, newSignedInPage } from "tests/helper/roleUser";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import {
  editSheet,
  linkedDepartmentIds,
  locationDetails,
  locationTree,
  openEditSheet,
  openLocationSettings,
  settingsPath,
  subLocationNames,
  unlinkLocationFromDepartment,
} from "./locationSettings";

test.use({ storageState: "tests/.auth/user.json" });

// Manage a location's organizations
// (flows/facility/location/manage-location-organizations) against the real
// backend: link and unlink a department, and what the link gives the
// department's members.

const manageSheet = (page: Page) =>
  page.getByRole("dialog", { name: "Manage Organizations", exact: true });

async function openManageSheet(page: Page) {
  await editSheet(page)
    .getByRole("button", { name: "Manage Organizations" })
    .click();
  await expect(manageSheet(page)).toBeVisible();
  await expect(
    manageSheet(page).getByText(
      "Add or remove organizations from this location",
    ),
  ).toBeVisible();
}

test.describe("Manage a location's organizations", () => {
  let facilityId: string;

  test.beforeEach(() => {
    facilityId = getFacilityId();
  });

  test("links and unlinks a department on a location", async ({
    page,
    request,
  }) => {
    const department = await createDepartment(request, facilityId);
    const location = await createLocation(request, facilityId, { form: "wa" });
    await openLocationSettings(page, facilityId, location);
    const details = locationDetails(page, location.name);

    await test.step("A new location has no departments", async () => {
      await expect(details.getByText("Departments")).toHaveCount(0);
      await openEditSheet(page, location.name);
      await expect(
        editSheet(page).getByText("No departments assigned"),
      ).toBeVisible();
      await openManageSheet(page);
      await expect(
        manageSheet(page).getByText("No organizations added yet"),
      ).toBeVisible();
    });

    await test.step("Link the department", async () => {
      // Care selects the admin's own department; clear it first.
      await expect(departmentCards(manageSheet(page))).toHaveText([
        "Administration",
      ]);
      await manageSheet(page)
        .getByRole("button", { name: "Remove Administration" })
        .click();
      await expect(departmentCards(manageSheet(page))).toHaveCount(0);
      const add = manageSheet(page).getByRole("button", {
        name: "Add Organizations",
      });
      await expect(add).toBeDisabled();
      await selectDepartment(page, manageSheet(page), department.name, {
        multiple: true,
      });
      await expect(departmentCards(manageSheet(page))).toHaveText([
        department.name,
      ]);
      await add.click();
      await expectToast(page, "Organization added successfully");
      await expect(manageSheet(page)).toBeHidden();
    });

    await test.step("The sheet and the details show the department, also after a reload", async () => {
      await expect(
        editSheet(page).getByText(department.name, { exact: true }),
      ).toBeVisible();
      await expect(
        editSheet(page).getByText("No departments assigned"),
      ).toHaveCount(0);
      await editSheet(page).getByRole("button", { name: "Close" }).click();
      await expect(editSheet(page)).toBeHidden();
      await expect(details.getByText("Departments")).toBeVisible();
      await expect(
        details.getByText(department.name, { exact: true }),
      ).toBeVisible();
      await page.reload();
      await expect(
        details.getByText(department.name, { exact: true }),
      ).toBeVisible();
      expect(await linkedDepartmentIds(facilityId, location.id)).toEqual([
        department.id,
      ]);
    });

    await test.step("The linked department is listed and marked Linked", async () => {
      await openEditSheet(page, location.name);
      await openManageSheet(page);
      await expect(manageSheet(page)).toHaveText(
        new RegExp(`Current Organizations[\\s\\S]*${department.name}`),
      );
      await expect(
        manageSheet(page).getByText("No organizations added yet"),
      ).toHaveCount(0);
      await departmentTrigger(manageSheet(page)).click();
      const search = page.getByRole("combobox", { name: "Search departments" });
      await search.fill(department.name);
      const row = page
        .getByRole("treeitem", { name: department.name, exact: true })
        .first();
      await expect(row.getByText("Linked", { exact: true })).toBeVisible();
      await expect(
        row.getByRole("checkbox", { name: department.name, exact: true }),
      ).toBeDisabled();
      await page.keyboard.press("Escape");
      await expect(search).toBeHidden();
      await expect(manageSheet(page)).toBeVisible();
    });

    await test.step("The trash button unlinks it at once", async () => {
      // The current departments render as rows with the name and an
      // unlabelled trash button.
      const current = manageSheet(page)
        .locator("div")
        .filter({ has: page.getByText(department.name, { exact: true }) })
        .filter({ has: page.locator(".lucide-trash-2") });
      await current.last().getByRole("button").click();
      await expectToast(page, "Organization removed successfully");
      await expect(
        manageSheet(page).getByText("No organizations added yet"),
      ).toBeVisible();
      await manageSheet(page).getByRole("button", { name: "Close" }).click();
      await expect(manageSheet(page)).toBeHidden();
      await expect(
        editSheet(page).getByText("No departments assigned"),
      ).toBeVisible();
      expect(await linkedDepartmentIds(facilityId, location.id)).toEqual([]);
    });

    await test.step("The details no longer list departments", async () => {
      await editSheet(page).getByRole("button", { name: "Close" }).click();
      await expect(editSheet(page)).toBeHidden();
      await page.reload();
      await expect(
        page.getByRole("heading", { name: location.name, level: 3 }),
      ).toBeVisible();
      await expect(details.getByText("Departments")).toHaveCount(0);
      await expect(details.getByText(department.name)).toHaveCount(0);
    });
  });

  test("a linked department gives its members access to the location and the locations inside it", async ({
    browser,
    request,
  }) => {
    const department = await createDepartment(request, facilityId);
    const parent = await createLocation(request, facilityId, { form: "wa" });
    const child = await createLocation(request, facilityId, {
      form: "ro",
      parent: parent.id,
    });
    // A nurse whose only role is in the department, not in Administration.
    const nurse = await createRoleUser({
      role: "Nurse",
      facilityOrganizationId: department.id,
    });
    const { context, page } = await newSignedInPage(browser, nurse);
    try {
      await test.step("Before the link, the nurse finds neither location", async () => {
        await page.goto(settingsPath(facilityId));
        await expect(
          page.getByRole("heading", { name: "Locations", level: 1 }),
        ).toBeVisible();
        await expect(page.getByText("No locations found")).toBeVisible();
        await expect(
          locationTree(page).getByText("No locations available"),
        ).toBeVisible();
        await page.goto(settingsPath(facilityId, child.id));
        await expect(
          page.getByText("This location could not be found."),
        ).toBeVisible();
      });

      await linkLocationToDepartment(
        request,
        facilityId,
        parent.id,
        department.id,
      );

      await test.step("After the link, the nurse sees the location and the one inside it", async () => {
        await page.goto(settingsPath(facilityId));
        await expect(subLocationNames(page)).toHaveText([parent.name]);
        await expect(
          locationTree(page).getByRole("button", {
            name: parent.name,
            exact: true,
          }),
        ).toBeVisible();
        await openLocationSettings(page, facilityId, parent);
        await expect(
          locationDetails(page, parent.name).getByText(department.name, {
            exact: true,
          }),
        ).toBeVisible();
        await expect(subLocationNames(page)).toHaveText([child.name]);
        await openLocationSettings(page, facilityId, child);
      });

      await unlinkLocationFromDepartment(facilityId, parent.id, department.id);

      await test.step("After the unlink, the access is gone for both", async () => {
        await page.goto(settingsPath(facilityId));
        await expect(page.getByText("No locations found")).toBeVisible();
        await expect(subLocationNames(page)).toHaveCount(0);
        await page.goto(settingsPath(facilityId, child.id));
        await expect(
          page.getByText("This location could not be found."),
        ).toBeVisible();
      });
    } finally {
      await context.close();
    }
  });
});
