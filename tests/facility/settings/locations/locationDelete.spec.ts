import { expect, test } from "@playwright/test";
import { addDays } from "date-fns";
import { createLifecycleEncounter } from "tests/facility/patient/encounter/encounterLifecycle";
import {
  assignLocationToEncounter,
  createLocation,
  createLocationHierarchy,
} from "tests/helper/locations";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import {
  bedGridTile,
  bedNames,
  closeActionsMenu,
  confirmRemove,
  editSheet,
  expectEditSheetLoaded,
  openActionsMenu,
  openEditSheet,
  openLocationSettings,
  removeDialog,
  savedChildNames,
  searchByName,
  settingsPath,
  subLocationNames,
} from "./locationSettings";

test.use({ storageState: "tests/.auth/user.json" });

// Delete a location (flows/facility/location/delete-location) against the
// real backend. Each test has its own location hierarchy.

const REMOVED = "Location removed successfully";

test.describe("Delete a location", () => {
  let facilityId: string;

  test.beforeEach(() => {
    facilityId = getFacilityId();
  });

  test("deletes a sub-location from its row menu, and it stays deleted", async ({
    page,
    request,
  }) => {
    const { root, ward, rooms } = await createLocationHierarchy(
      request,
      facilityId,
      { rooms: 2 },
    );
    const target = rooms[1];
    await openLocationSettings(page, facilityId, root);
    await expect(page.getByText("Sub-locations · 3")).toBeVisible();

    await test.step("Cancel keeps the location", async () => {
      const menu = await openActionsMenu(page, target.name);
      await menu.getByRole("menuitem", { name: "Delete" }).click();
      const dialog = removeDialog(page, target.name);
      await expect(dialog).toContainText(
        `Are you sure you want to delete ${target.name}?`,
      );
      await dialog.getByRole("button", { name: "Cancel" }).click();
      await expect(dialog).toBeHidden();
      await expect(subLocationNames(page)).toHaveText([
        ward.name,
        rooms[0].name,
        target.name,
      ]);
    });

    await test.step("Remove deletes it", async () => {
      const menu = await openActionsMenu(page, target.name);
      await menu.getByRole("menuitem", { name: "Delete" }).click();
      await confirmRemove(page, target.name);
      await expectToast(page, REMOVED);
      await expect(removeDialog(page, target.name)).toBeHidden();
      await expect(subLocationNames(page)).toHaveText([
        ward.name,
        rooms[0].name,
      ]);
      await expect(page.getByText("Sub-locations · 2")).toBeVisible();
    });

    await test.step("It is still gone after a reload, and its page says so", async () => {
      await page.reload();
      await expect(subLocationNames(page)).toHaveText([
        ward.name,
        rooms[0].name,
      ]);
      expect(await savedChildNames(facilityId, root.id, "kind")).toEqual([
        ward.name,
        rooms[0].name,
      ]);
      await page.goto(settingsPath(facilityId, target.id));
      await expect(
        page.getByText("This location could not be found."),
      ).toBeVisible();
    });
  });

  test("deleting the open location goes to the location that held it", async ({
    page,
    request,
  }) => {
    const { root, ward, rooms } = await createLocationHierarchy(
      request,
      facilityId,
      { rooms: 1 },
    );
    const room = rooms[0];
    await openLocationSettings(page, facilityId, room);

    await test.step("The sheet warns that a deletion cannot be undone", async () => {
      await openEditSheet(page, room.name);
      await expect(
        editSheet(page).getByText("Delete this location", { exact: true }),
      ).toBeVisible();
      await expect(
        editSheet(page).getByText("This action cannot be undone."),
      ).toBeVisible();
    });

    await test.step("Remove opens the parent location", async () => {
      await editSheet(page)
        .getByRole("button", { name: "Delete", exact: true })
        .click();
      await confirmRemove(page, room.name);
      await expectToast(page, REMOVED);
      await expect(page).toHaveURL(settingsPath(facilityId, root.id));
      await expect(
        page.getByRole("heading", { name: root.name, level: 3 }),
      ).toBeVisible();
      await expect(subLocationNames(page)).toHaveText([ward.name]);
    });
  });

  test("deleting an open top-level location goes to the Locations list", async ({
    page,
    request,
  }) => {
    const location = await createLocation(request, facilityId, { form: "bu" });
    await openLocationSettings(page, facilityId, location);
    await openEditSheet(page, location.name);
    await editSheet(page)
      .getByRole("button", { name: "Delete", exact: true })
      .click();
    await confirmRemove(page, location.name);
    await expectToast(page, REMOVED);
    await expect(page).toHaveURL(settingsPath(facilityId));
    await expect(
      page.getByRole("heading", { name: "Locations", level: 1 }),
    ).toBeVisible();
    await searchByName(page).fill(location.name);
    await expect(page.getByText("No locations found")).toBeVisible();
  });

  test("a location that holds others or has a patient offers no Delete", async ({
    page,
    request,
  }) => {
    const { root, ward, rootBed, beds } = await createLocationHierarchy(
      request,
      facilityId,
      { rooms: 1, beds: 1 },
    );
    const { encounterId } = await createLifecycleEncounter();
    await assignLocationToEncounter(
      request,
      facilityId,
      rootBed.id,
      encounterId,
    );
    await openLocationSettings(page, facilityId, root);

    await test.step("The ward holds a bed: no Delete in its menu or its sheet", async () => {
      const menu = await openActionsMenu(page, ward.name);
      await expect(menu.getByRole("menuitem")).toHaveText(["Move Down"]);
      await closeActionsMenu(page);
      await page
        .locator('[data-slot="table-body"] tr')
        .filter({ hasText: ward.name })
        .getByRole("button", { name: "Edit Location" })
        .click();
      await expectEditSheetLoaded(page);
      await expect(
        editSheet(page).getByText("Delete this location"),
      ).toHaveCount(0);
      await expect(
        editSheet(page).getByRole("button", { name: "Delete", exact: true }),
      ).toHaveCount(0);
      await editSheet(page).getByRole("button", { name: "Close" }).click();
      await expect(editSheet(page)).toBeHidden();
    });

    await test.step("The bed with a patient: no Delete in its menu or its sheet", async () => {
      const menu = await openActionsMenu(page, rootBed.name);
      await expect(menu.getByRole("menuitem")).toHaveText(["Move Later"]);
      await closeActionsMenu(page);
      await bedGridTile(page, rootBed.name)
        .getByRole("button", { name: rootBed.name, exact: true })
        .click();
      await expectEditSheetLoaded(page);
      await expect(
        editSheet(page).getByRole("textbox", { name: "Name" }),
      ).toHaveValue(rootBed.name);
      await expect(
        editSheet(page).getByText("Delete this location"),
      ).toHaveCount(0);
      await editSheet(page).getByRole("button", { name: "Close" }).click();
      await expect(editSheet(page)).toBeHidden();
    });

    await test.step("A free bed beside it still offers Delete", async () => {
      const menu = await openActionsMenu(page, beds[0].name);
      await expect(menu.getByRole("menuitem")).toHaveText([
        "Move Earlier",
        "Delete",
      ]);
      await closeActionsMenu(page);
    });

    await test.step("The open location holds others: no Delete in its sheet", async () => {
      await openEditSheet(page, root.name);
      await expect(
        editSheet(page).getByText("Delete this location"),
      ).toHaveCount(0);
    });
  });

  test("a bed held for a planned stay is refused, and stays", async ({
    page,
    request,
  }) => {
    const { root, rootBed, beds } = await createLocationHierarchy(
      request,
      facilityId,
      { beds: 1 },
    );
    const { encounterId } = await createLifecycleEncounter();
    // A plan for tomorrow puts no patient on the bed, so Care offers Delete;
    // the backend still refuses while the plan is open.
    await assignLocationToEncounter(
      request,
      facilityId,
      rootBed.id,
      encounterId,
      { status: "planned", start: addDays(new Date(), 1) },
    );
    await openLocationSettings(page, facilityId, root);

    const menu = await openActionsMenu(page, rootBed.name);
    await menu.getByRole("menuitem", { name: "Delete" }).click();
    await confirmRemove(page, rootBed.name);
    await expectToast(page, "Location has patients assigned to it");
    await expect(page.getByText(REMOVED)).toHaveCount(0);
    await expect(bedNames(page)).toHaveText([rootBed.name, beds[0].name]);

    await page.reload();
    await expect(bedNames(page)).toHaveText([rootBed.name, beds[0].name]);
    expect(await savedChildNames(facilityId, root.id, "instance")).toEqual([
      rootBed.name,
      beds[0].name,
    ]);
  });
});
