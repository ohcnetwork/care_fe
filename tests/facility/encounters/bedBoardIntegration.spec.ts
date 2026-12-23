import { expect, test } from "@playwright/test";
import {
  createLifecycleEncounter,
  getEncounter,
} from "tests/facility/patient/encounter/encounterLifecycle";
import {
  bedBoard,
  bedBoardTile,
  bedChip,
  openBedBoard,
} from "tests/facility/settings/locations/locationSettings";
import {
  assignLocationToEncounter,
  createLocationHierarchy,
} from "tests/helper/locations";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

// View the bed board (flows/facility/location/view-the-bed-board) against
// the real backend; the mocked layout checks are in bedBoard.spec.ts.

test.describe("Bed board with real beds", () => {
  test("a patient placed on a bed shows on the board, the other beds are Free", async ({
    page,
    request,
  }) => {
    const facilityId = getFacilityId();
    const { root, ward, rootBed, beds } = await createLocationHierarchy(
      request,
      facilityId,
      { beds: 1 },
    );
    const encounter = await createLifecycleEncounter({ facilityId });
    const { patient } = await getEncounter(encounter.encounterId);
    await assignLocationToEncounter(
      request,
      facilityId,
      rootBed.id,
      encounter.encounterId,
    );

    await openBedBoard(page, facilityId, root);
    const tiles = bedBoard(page).locator('[data-cy="bed-tile"]');

    await test.step("The counts cover the location's own beds", async () => {
      await expect(tiles).toHaveCount(2);
      await expect(bedChip(page, "All 2")).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await expect(bedChip(page, "Occupied 1")).toBeVisible();
      await expect(bedChip(page, "Reserved 0")).toBeVisible();
      await expect(bedChip(page, "Free 1")).toBeVisible();
      await expect(bedChip(page, "Unavailable 0")).toBeVisible();
    });

    await test.step("The occupied tile shows the patient and links to the encounter", async () => {
      const occupied = bedBoardTile(page, rootBed.name);
      await expect(occupied).toHaveAttribute("data-state", "patient");
      await expect(
        occupied.getByRole("heading", { name: patient.name }),
      ).toBeVisible();
      await expect(occupied.getByText("In Progress")).toBeVisible();
      await expect(
        occupied.getByRole("link", { name: "View Encounter" }),
      ).toHaveAttribute("href", `${encounter.path}/updates`);
    });

    await test.step("The other bed is Free", async () => {
      const free = bedBoardTile(page, beds[0].name);
      await expect(free).toHaveAttribute("data-state", "free");
      await expect(free.getByText("Free", { exact: true })).toBeVisible();
      await expect(free.getByText("Ready for admission")).toBeVisible();
    });

    await test.step("Filters and the search find the patient's bed", async () => {
      await bedChip(page, "Occupied 1").click();
      await expect(tiles).toHaveCount(1);
      await expect(bedBoardTile(page, rootBed.name)).toBeVisible();
      await bedChip(page, "All 2").click();
      await bedBoard(page)
        .getByRole("searchbox", { name: "Search beds or patients" })
        .fill(patient.name);
      await expect(tiles).toHaveCount(1);
      await expect(bedBoardTile(page, rootBed.name)).toBeVisible();
    });

    await test.step("The ward's bed is on the ward's own board", async () => {
      await bedBoard(page)
        .getByRole("searchbox", { name: "Search beds or patients" })
        .fill("");
      await bedBoard(page)
        .getByRole("navigation", { name: "More areas" })
        .getByRole("button", { name: ward.name, exact: true })
        .click();
      await expect(
        bedBoard(page).getByRole("heading", { name: ward.name, level: 2 }),
      ).toBeVisible();
      await expect(tiles).toHaveCount(1);
      await expect(bedChip(page, "Free 1")).toBeVisible();
      await expect(bedChip(page, "Occupied 0")).toBeVisible();
    });
  });
});
