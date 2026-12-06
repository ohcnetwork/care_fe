import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import {
  createLocation,
  createLocationHierarchy,
} from "tests/helper/locations";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import {
  addSheet,
  bedNames,
  confirmRemove,
  editSheet,
  getLocation,
  locationDetails,
  openActionsMenu,
  openEditSheet,
  openLocationSettings,
  savedChildNames,
  searchByName,
  settingsPath,
  subLocationNames,
} from "./locationSettings";

// Who may change locations (the Permissions tables of
// flows/facility/location/*), with the fixture Staff and Nurse, who hold
// their roles in the facility's root department, Administration. Care shows
// every control to every role; the backend refuses, and the page says so.

const CANNOT_CREATE = "You do not have permission to create a location";
const CANNOT_UPDATE = "You do not have permission to update this location";

/** Opens Add Location, names the location and selects Create. */
async function addLocation(page: Page, name: string) {
  await page.getByRole("button", { name: "Add Location" }).click();
  await addSheet(page).getByRole("textbox", { name: "Name" }).fill(name);
  await addSheet(page)
    .getByRole("button", { name: "Create", exact: true })
    .click();
}

test.describe("Location permissions", () => {
  let facilityId: string;

  test.beforeEach(() => {
    facilityId = getFacilityId();
  });

  test.describe("as Staff", () => {
    test.use({ storageState: "tests/.auth/staff.json" });

    test("staff can add a room inside a location but not a top-level location", async ({
      page,
      request,
    }) => {
      const parent = await createLocation(request, facilityId, { form: "wa" });
      const topName = `Staff Top ${faker.string.alphanumeric(8)}`;
      const roomName = `Staff Room ${faker.string.alphanumeric(8)}`;

      await test.step("A top-level location is refused", async () => {
        await page.goto(settingsPath(facilityId));
        await addLocation(page, topName);
        await expectToast(page, CANNOT_CREATE);
        await expect(page.getByText("Location Created")).toHaveCount(0);
        // The sheet stays open with what was typed.
        await expect(
          addSheet(page).getByRole("textbox", { name: "Name" }),
        ).toHaveValue(topName);
        await addSheet(page)
          .getByRole("button", { name: "Cancel", exact: true })
          .click();
        await expect(addSheet(page)).toBeHidden();
        await page.reload();
        await searchByName(page).fill(topName);
        await expect(page.getByText("No locations found")).toBeVisible();
      });

      await test.step("A room inside a ward is created", async () => {
        await openLocationSettings(page, facilityId, parent);
        await expect(page.getByText("No child locations found")).toBeVisible();
        await addLocation(page, roomName);
        await expectToast(page, "Location Created");
        await expect(addSheet(page)).toBeHidden();
        await expect(subLocationNames(page)).toHaveText([roomName]);
        await expect(page.getByText("Sub-locations · 1")).toBeVisible();
        expect(await savedChildNames(facilityId, parent.id, "kind")).toEqual([
          roomName,
        ]);
      });
    });
  });

  test.describe("as a Nurse", () => {
    test.use({ storageState: "tests/.auth/nurse.json" });

    test("a nurse can open locations but cannot edit or add them", async ({
      page,
      request,
    }) => {
      const { root, ward } = await createLocationHierarchy(request, facilityId);
      const { description } = await getLocation(facilityId, root.id);

      await test.step("The nurse opens the location and what it holds", async () => {
        await openLocationSettings(page, facilityId, root);
        await expect(subLocationNames(page)).toHaveText([ward.name]);
        await expect(page.getByText("Beds · 1")).toBeVisible();
      });

      await test.step("Saving a change is refused and nothing changes", async () => {
        await openEditSheet(page, root.name);
        await editSheet(page)
          .getByRole("textbox", { name: "Description" })
          .fill(faker.lorem.sentence());
        await editSheet(page)
          .getByRole("button", { name: "Update", exact: true })
          .click();
        await expectToast(page, CANNOT_UPDATE);
        await expect(page.getByText("Location Updated")).toHaveCount(0);
        await editSheet(page)
          .getByRole("button", { name: "Cancel", exact: true })
          .click();
        await expect(editSheet(page)).toBeHidden();
        await page.reload();
        await expect(
          locationDetails(page, root.name).getByText(description, {
            exact: true,
          }),
        ).toBeVisible();
        expect((await getLocation(facilityId, root.id)).description).toBe(
          description,
        );
      });

      await test.step("Adding a location inside it is refused", async () => {
        const name = `Nurse Room ${faker.string.alphanumeric(8)}`;
        await addLocation(page, name);
        await expectToast(page, CANNOT_CREATE);
        await addSheet(page)
          .getByRole("button", { name: "Cancel", exact: true })
          .click();
        await page.reload();
        await expect(subLocationNames(page)).toHaveText([ward.name]);
      });
    });

    test("a nurse cannot reorder or delete beds", async ({ page, request }) => {
      const { root, rootBed, beds } = await createLocationHierarchy(
        request,
        facilityId,
        { beds: 1 },
      );
      const order = [rootBed.name, beds[0].name];
      await openLocationSettings(page, facilityId, root);
      await expect(bedNames(page)).toHaveText(order);

      await test.step("Move Later is refused and the order stays", async () => {
        const menu = await openActionsMenu(page, rootBed.name);
        await menu.getByRole("menuitem", { name: "Move Later" }).click();
        // Each of the two saves is refused with its own message.
        await expect(
          page
            .locator("li[data-sonner-toast]")
            .filter({ hasText: CANNOT_UPDATE })
            .first(),
        ).toBeVisible();
        await expect(
          page.getByText("Location order updated successfully"),
        ).toHaveCount(0);
        await page.reload();
        await expect(bedNames(page)).toHaveText(order);
        expect(await savedChildNames(facilityId, root.id, "instance")).toEqual(
          order,
        );
      });

      await test.step("Delete is refused and the bed stays", async () => {
        const menu = await openActionsMenu(page, beds[0].name);
        await menu.getByRole("menuitem", { name: "Delete" }).click();
        await confirmRemove(page, beds[0].name);
        await expectAndDismissToast(page, CANNOT_UPDATE);
        await expect(
          page.getByText("Location removed successfully"),
        ).toHaveCount(0);
        await page.reload();
        await expect(bedNames(page)).toHaveText(order);
      });
    });
  });
});
