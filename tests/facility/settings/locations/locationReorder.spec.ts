import { expect, type Page, test } from "@playwright/test";
import { createLocationHierarchy } from "tests/helper/locations";
import { expectAndDismissToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import {
  bedNames,
  closeActionsMenu,
  locationTree,
  openActionsMenu,
  openLocationSettings,
  savedChildNames,
  searchByName,
  subLocationNames,
} from "./locationSettings";

test.use({ storageState: "tests/.auth/user.json" });

// Reorder locations (flows/facility/location/reorder-locations) against the
// real backend: each move swaps two neighbours and the order is saved.

const ORDER_UPDATED = "Location order updated successfully";

/** Picks an item of a row's or tile's "⋮" menu. */
async function moveWith(page: Page, name: string, item: string) {
  const menu = await openActionsMenu(page, name);
  await menu.getByRole("menuitem", { name: item, exact: true }).click();
  await expectAndDismissToast(page, ORDER_UPDATED);
}

test.describe("Reorder locations", () => {
  let facilityId: string;

  test.beforeEach(() => {
    facilityId = getFacilityId();
  });

  test("moves a sub-location down and up, and the order is saved", async ({
    page,
    request,
  }) => {
    const { root, ward, rooms } = await createLocationHierarchy(
      request,
      facilityId,
      { rooms: 2 },
    );
    const [room1, room2] = rooms;
    // The open location's sub-locations in the tree, in order.
    const treeNames = locationTree(page).getByRole("button", {
      name: new RegExp(`^${root.name} (Ward|Room \\d)$`),
    });
    await openLocationSettings(page, facilityId, root);
    await expect(subLocationNames(page)).toHaveText([
      ward.name,
      room1.name,
      room2.name,
    ]);

    await test.step("The first row moves only down, the last only up", async () => {
      // The ward holds a bed, so it cannot be deleted either.
      let menu = await openActionsMenu(page, ward.name);
      await expect(menu.getByRole("menuitem")).toHaveText(["Move Down"]);
      await closeActionsMenu(page);
      menu = await openActionsMenu(page, room2.name);
      await expect(menu.getByRole("menuitem")).toHaveText([
        "Move Up",
        "Delete",
      ]);
      await closeActionsMenu(page);
    });

    await test.step("Move Down swaps Room 1 with Room 2", async () => {
      await moveWith(page, room1.name, "Move Down");
      await expect(subLocationNames(page)).toHaveText([
        ward.name,
        room2.name,
        room1.name,
      ]);
      await expect(treeNames).toHaveText([ward.name, room2.name, room1.name]);
    });

    await test.step("The new order is kept after a reload", async () => {
      await page.reload();
      await expect(subLocationNames(page)).toHaveText([
        ward.name,
        room2.name,
        room1.name,
      ]);
      expect(await savedChildNames(facilityId, root.id, "kind")).toEqual([
        ward.name,
        room2.name,
        room1.name,
      ]);
    });

    await test.step("Move Up puts Room 1 back", async () => {
      await moveWith(page, room1.name, "Move Up");
      await expect(subLocationNames(page)).toHaveText([
        ward.name,
        room1.name,
        room2.name,
      ]);
      await page.reload();
      await expect(subLocationNames(page)).toHaveText([
        ward.name,
        room1.name,
        room2.name,
      ]);
    });
  });

  test("beds move earlier and later; a search hides the moves", async ({
    page,
    request,
  }) => {
    const { root, rootBed, beds } = await createLocationHierarchy(
      request,
      facilityId,
      { rooms: 1, beds: 2 },
    );
    const [bed1, bed2] = beds;
    await openLocationSettings(page, facilityId, root);
    await expect(bedNames(page)).toHaveText([
      rootBed.name,
      bed1.name,
      bed2.name,
    ]);

    await test.step("Beds move only among beds, earlier or later", async () => {
      // The first bed comes after the sub-locations, yet has no Move Earlier.
      let menu = await openActionsMenu(page, rootBed.name);
      await expect(menu.getByRole("menuitem")).toHaveText([
        "Move Later",
        "Delete",
      ]);
      await closeActionsMenu(page);
      menu = await openActionsMenu(page, bed1.name);
      await expect(menu.getByRole("menuitem")).toHaveText([
        "Move Earlier",
        "Move Later",
        "Delete",
      ]);
      await closeActionsMenu(page);
    });

    await test.step("Move Later swaps Bed 1 with Bed 2, and it is saved", async () => {
      await moveWith(page, bed1.name, "Move Later");
      await expect(bedNames(page)).toHaveText([
        rootBed.name,
        bed2.name,
        bed1.name,
      ]);
      await page.reload();
      await expect(bedNames(page)).toHaveText([
        rootBed.name,
        bed2.name,
        bed1.name,
      ]);
      expect(await savedChildNames(facilityId, root.id, "instance")).toEqual([
        rootBed.name,
        bed2.name,
        bed1.name,
      ]);
    });

    await test.step("Move Earlier puts Bed 1 back", async () => {
      const menu = await openActionsMenu(page, bed1.name);
      // Bed 1 is last now.
      await expect(menu.getByRole("menuitem")).toHaveText([
        "Move Earlier",
        "Delete",
      ]);
      await menu.getByRole("menuitem", { name: "Move Earlier" }).click();
      await expectAndDismissToast(page, ORDER_UPDATED);
      await expect(bedNames(page)).toHaveText([
        rootBed.name,
        bed1.name,
        bed2.name,
      ]);
    });

    await test.step("While the search has text, the menu has no moves", async () => {
      await searchByName(page).fill("Bed");
      await expect(bedNames(page)).toHaveText([
        rootBed.name,
        bed1.name,
        bed2.name,
      ]);
      const menu = await openActionsMenu(page, bed1.name);
      await expect(menu.getByRole("menuitem")).toHaveText(["Delete"]);
      await closeActionsMenu(page);
      await searchByName(page).fill("");
      const cleared = await openActionsMenu(page, bed1.name);
      await expect(cleared.getByRole("menuitem")).toHaveText([
        "Move Earlier",
        "Move Later",
        "Delete",
      ]);
      await closeActionsMenu(page);
    });
  });
});
