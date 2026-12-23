import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import {
  createLocation,
  createLocationHierarchy,
} from "tests/helper/locations";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import {
  bedBoard,
  bedBoardTile,
  createLocationTag,
  editSheet,
  getLocation,
  locationDetails,
  openBedBoard,
  openEditSheet,
  openLocationSettings,
  setLocationTags,
} from "./locationSettings";

const TAGS_UPDATED = "Tags updated successfully";

/** The tag picker opened from Add Tags or Manage Tags. */
const tagPicker = (page: Page) => page.getByRole("menu");

/** Opens the tag picker from the Edit Location sheet and searches it. */
async function searchTagPicker(page: Page, text: string) {
  await editSheet(page)
    .getByRole("button", { name: /^(Add|Manage) Tags$/ })
    .click();
  await expect(tagPicker(page)).toBeVisible();
  await tagPicker(page).getByPlaceholder("Search tags").fill(text);
}

/**
 * Closes the tag picker, leaving the sheet open. Escape goes to the picker
 * itself, since its search box keeps keys to itself; a group's panel takes
 * the first Escape. (A click outside, such as on a toast, would close it
 * too, so toasts are dismissed only after this.)
 */
async function closeTagPicker(page: Page) {
  await expect(async () => {
    if (await tagPicker(page).isVisible()) {
      await tagPicker(page).press("Escape", { timeout: 2000 });
    }
    await expect(tagPicker(page)).toBeHidden({ timeout: 2000 });
  }).toPass();
  await expect(editSheet(page)).toBeVisible();
}

/** The ids of a location's tags, as the API returns them. */
async function locationTagIds(facilityId: string, locationId: string) {
  const { tags } = await getLocation(facilityId, locationId);
  return tags.map(({ id }) => id);
}

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Facility Location Tags", () => {
  let facilityId: string;

  test.beforeEach(() => {
    facilityId = getFacilityId();
  });

  test("A tagged location keeps tag controls in settings and fills forms from its workspace", async ({
    page,
  }) => {
    const tagName = `Loc Tag ${Date.now()}`;
    const locationName = `${faker.company.name()} ${faker.string.alphanumeric(6)}`;

    await test.step("Create a location tag config", async () => {
      await page.goto(`/facility/${facilityId}/settings/tag_config`);
      await page.getByRole("button", { name: "Add tag config" }).click();
      await page.getByRole("textbox", { name: "Display name *" }).fill(tagName);
      await page.getByRole("combobox", { name: "Category" }).click();
      await page.getByRole("option", { name: "Admin" }).click();
      await page.getByRole("combobox", { name: "Resource" }).click();
      await page.getByRole("option", { name: "Location" }).click();
      await page.getByRole("button", { name: "Create tag config" }).click();
      await expect(
        page
          .locator("li[data-sonner-toast]")
          .getByText("Tag Config created successfully"),
      ).toBeVisible();
    });

    await test.step("Create a location", async () => {
      await page.goto(`/facility/${facilityId}/settings/locations`);
      await page.getByRole("button", { name: "Add Location" }).click();
      await page.getByRole("textbox", { name: "Name" }).fill(locationName);
      await page.getByRole("button", { name: "Create" }).click();
      await expect(
        page.locator("li[data-sonner-toast]").getByText("Location Created"),
      ).toBeVisible();
    });

    await test.step("Assign tag to the location from its edit sheet", async () => {
      await page
        .getByRole("textbox", { name: "Search by name" })
        .fill(locationName);
      await page.locator("button[title='Edit Location']").first().click();
      await page
        .getByRole("dialog", { name: "Edit Location", exact: true })
        .getByRole("button", { name: "Add Tags", exact: true })
        .click();
      await page.getByText(tagName, { exact: true }).click();
      await expect(
        page
          .locator("li[data-sonner-toast]")
          .getByText("Tags updated successfully"),
      ).toBeVisible();
      // Close the tag picker, then the sheet.
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
    });

    await test.step("The location's page shows the tag and keeps tag controls, without a questionnaire action", async () => {
      await page.getByRole("cell", { name: locationName, exact: true }).click();
      await expect(
        page.getByRole("heading", { name: locationName, exact: true }),
      ).toBeVisible();
      await expect(page.getByText(tagName, { exact: true })).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Fill questionnaire", exact: true }),
      ).toHaveCount(0);

      await page.getByRole("button", { name: "Edit", exact: true }).click();
      const sheet = page.getByRole("dialog", {
        name: "Edit Location",
        exact: true,
      });
      await expect(
        sheet.getByRole("button", { name: "Manage Tags", exact: true }),
      ).toBeVisible();
      await sheet.getByRole("button", { name: "Close", exact: true }).click();
      await expect(sheet).toBeHidden();
    });

    await test.step("Open a form from the location workspace and return to its settings", async () => {
      const settingsUrl = page.url();
      const locationId = new URL(settingsUrl).pathname.split("/").at(-1);
      const locationPath = `/facility/${facilityId}/locations/${locationId}`;
      await page.goto(`${locationPath}/overview`);
      await page
        .locator('[data-cy="location-overview-page"]')
        .getByRole("button", { name: /Submit forms/ })
        .click();
      const picker = page.getByRole("dialog", { name: "Forms", exact: true });
      await picker.getByPlaceholder("Search Forms").fill("E2E Location");
      await picker
        .getByRole("option", {
          name: "E2E Location Questionnaire",
          exact: true,
        })
        .click();
      await expect(
        page.getByRole("region", { name: "Form canvas" }),
      ).toBeVisible();
      await expect(page.locator('[data-sidebar="sidebar"]')).toHaveCount(0);
      await expect(
        page.getByRole("tab", { name: "Patient Clinical History" }),
      ).toHaveCount(0);
      await page.getByRole("button", { name: "Close", exact: true }).click();
      await expect(page).toHaveURL(`${locationPath}/responses`);
      await page.goto(settingsUrl);
      await expect(page.getByText(tagName, { exact: true })).toBeVisible();
    });
  });

  test("a group allows one tag at a time, and unticking removes it at once", async ({
    page,
    request,
  }) => {
    const suffix = faker.string.alpha(8);
    const location = await createLocation(request, facilityId, { form: "wa" });
    const group = await createLocationTag(facilityId, {
      display: `Isolation Group ${suffix}`,
    });
    const first = await createLocationTag(facilityId, {
      display: `Contact ${suffix}`,
      parent: group.id,
    });
    const second = await createLocationTag(facilityId, {
      display: `Airborne ${suffix}`,
      parent: group.id,
    });
    // The group's tags open in a panel beside the picker.
    const groupTag = (name: string) =>
      page.getByRole("checkbox", { name, exact: true });

    /** Opens the group's tags from the picker. */
    async function openGroup() {
      await searchTagPicker(page, group.display);
      await expect(tagPicker(page).getByText("Tag Groups")).toBeVisible();
      const groupButton = tagPicker(page).getByRole("button", {
        name: group.display,
      });
      await expect(groupButton).toContainText("Group");
      // The list settles as the search applies; a panel opened while it
      // re-renders closes again, so open it until it stays.
      await expect(async () => {
        if (!(await groupTag(first.display).isVisible())) {
          await groupButton.click({ timeout: 2000 });
        }
        await expect(groupTag(first.display)).toBeVisible({ timeout: 2000 });
      }).toPass();
    }

    await openLocationSettings(page, facilityId, location);
    await openEditSheet(page, location.name);
    await expect(editSheet(page).getByText("No tags assigned")).toBeVisible();

    await test.step("Tick the first tag of the group", async () => {
      await openGroup();
      await groupTag(first.display).click();
      await expectToast(page, TAGS_UPDATED);
      await closeTagPicker(page);
      await expectAndDismissToast(page, TAGS_UPDATED);
      await expect(
        editSheet(page).getByText(`${group.display}: ${first.display}`),
      ).toBeVisible();
      await expect(
        editSheet(page).getByRole("button", { name: "Manage Tags" }),
      ).toBeVisible();
    });

    await test.step("Ticking the second tag replaces the first", async () => {
      await openGroup();
      await expect(groupTag(first.display)).toBeChecked();
      await groupTag(second.display).click();
      await expectToast(page, TAGS_UPDATED);
      await closeTagPicker(page);
      await expectAndDismissToast(page, TAGS_UPDATED);
      await expect(
        editSheet(page).getByText(`${group.display}: ${second.display}`),
      ).toBeVisible();
      await expect(editSheet(page).getByText(first.display)).toHaveCount(0);
      expect(await locationTagIds(facilityId, location.id)).toEqual([
        second.id,
      ]);
    });

    await test.step("Unticking the tag removes it at once", async () => {
      await searchTagPicker(page, second.display);
      await expect(tagPicker(page).getByText("Selected Tags")).toBeVisible();
      await tagPicker(page)
        .getByRole("menuitemcheckbox", { name: second.display, checked: true })
        .click();
      await expectToast(page, TAGS_UPDATED);
      await closeTagPicker(page);
      await expect(editSheet(page).getByText("No tags assigned")).toBeVisible();
      await expect(
        editSheet(page).getByRole("button", { name: "Add Tags" }),
      ).toBeVisible();
      expect(await locationTagIds(facilityId, location.id)).toEqual([]);
    });

    await test.step("The details list no tags after a reload", async () => {
      await page.reload();
      await expect(
        page.getByRole("heading", { name: location.name, level: 3 }),
      ).toBeVisible();
      await expect(
        locationDetails(page, location.name).getByText("Tags"),
      ).toHaveCount(0);
    });
  });

  test("location and bed tags show on the overview and the bed board", async ({
    page,
    request,
  }) => {
    const { root, rootBed } = await createLocationHierarchy(
      request,
      facilityId,
    );
    const locationTag = await createLocationTag(facilityId, {
      display: `Oxygen Supply ${faker.string.alpha(8)}`,
    });
    const bedTag = await createLocationTag(facilityId, {
      display: `Ventilator ${faker.string.alpha(8)}`,
    });
    await setLocationTags(facilityId, root.id, [locationTag.id]);
    await setLocationTags(facilityId, rootBed.id, [bedTag.id]);

    await test.step("The settings details list the location's tag", async () => {
      await openLocationSettings(page, facilityId, root);
      await expect(
        locationDetails(page, root.name).getByText(locationTag.display, {
          exact: true,
        }),
      ).toBeVisible();
    });

    await test.step("The location's Overview shows its form, status and tag", async () => {
      await page.goto(`/facility/${facilityId}/locations/${root.id}/overview`);
      const details = page.getByRole("region", { name: "Location Details" });
      await expect(
        details.getByRole("heading", { name: root.name }),
      ).toBeVisible();
      await expect(
        details.getByText("Building", { exact: true }),
      ).toBeVisible();
      await expect(details.getByText("Active", { exact: true })).toBeVisible();
      await expect(
        details.getByText(locationTag.display, { exact: true }),
      ).toBeVisible();
    });

    await test.step("The bed board shows the location's tag in its header and the bed's tag on its tile", async () => {
      await openBedBoard(page, facilityId, root);
      const tile = bedBoardTile(page, rootBed.name);
      await expect(
        tile.getByText(bedTag.display, { exact: true }),
      ).toBeVisible();
      await expect(tile.getByText(locationTag.display)).toHaveCount(0);
      await expect(
        bedBoard(page).getByText(locationTag.display, { exact: true }),
      ).toBeVisible();
    });
  });

  test.describe("as a Nurse", () => {
    test.use({ storageState: "tests/.auth/nurse.json" });

    test("a nurse cannot change a location's tags", async ({
      page,
      request,
    }) => {
      const location = await createLocation(request, facilityId, {
        form: "wa",
      });
      const tag = await createLocationTag(facilityId);
      await openLocationSettings(page, facilityId, location);
      await openEditSheet(page, location.name);

      await searchTagPicker(page, tag.display);
      const option = tagPicker(page).getByRole("menuitemcheckbox", {
        name: tag.display,
      });
      await option.click();
      await expectToast(
        page,
        "You do not have permission to update this location",
      );
      await expect(page.getByText(TAGS_UPDATED)).toHaveCount(0);
      // The tick is put back.
      await expect(option).not.toBeChecked();
      await closeTagPicker(page);
      await expect(editSheet(page).getByText("No tags assigned")).toBeVisible();
      expect(await locationTagIds(facilityId, location.id)).toEqual([]);
    });
  });
});
