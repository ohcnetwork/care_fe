import {
  type APIRequestContext,
  expect,
  type Page,
  test,
} from "@playwright/test";
import { addHours, format, subHours } from "date-fns";
import {
  createLifecycleEncounter,
  encounterAction,
  encounterRegion,
  getEncounter,
  type LifecycleEncounter,
  openEncounter,
  openEncounterActions,
  statusBadge,
} from "tests/facility/patient/encounter/encounterLifecycle";
import { setEncounterStatus } from "tests/helper/encounter";
import {
  createDepartment,
  linkLocationToDepartment,
} from "tests/helper/facilitySeed";
import {
  assignLocationToEncounter,
  createLocation,
  createLocationHierarchy,
} from "tests/helper/locations";
import {
  apiRequest,
  createRoleUser,
  newSignedInPage,
} from "tests/helper/roleUser";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";

test.use({ storageState: "tests/.auth/user.json" });

// Assign an encounter location (flows/clinical/encounter/assign-encounter-location)
// against the real backend: assign a bed, move with and without Bed Hold,
// schedule and cancel a plan, complete a stay, mark one as an error, occupied
// and discharging beds, and the bed freed when the encounter closes. Each
// test has its own location hierarchy, so beds never collide.

const BED_ASSIGNED = "Bed Assigned Successfully";

const sheet = (page: Page) =>
  page.getByRole("dialog", { name: "Update Location" });
const assignTab = (page: Page) =>
  sheet(page).getByRole("tabpanel", { name: "Assign Location" });
const historyTab = (page: Page) =>
  sheet(page).getByRole("tabpanel", { name: "Location History" });
const locationPanel = (page: Page) =>
  page.getByRole("region", { name: "Location", exact: true });
/**
 * A bed in the picker. Its name starts with its icon's title, e.g. "Bed
 * Available and unselected", then the bed's name.
 */
const bedRadio = (page: Page, name: string) =>
  sheet(page).getByRole("radio", {
    name: new RegExp(`(^|\\s)${escapeRegExp(name)}$`),
  });
const sheetButton = (page: Page, name: string) =>
  sheet(page).getByRole("button", { name, exact: true });
/** The Confirm, Cancel Plan and discharge prompts of the sheet. */
const prompt = (page: Page) => page.getByRole("alertdialog");

/**
 * The sheet's date-time fields, in order: Start Time, then End Time. Their
 * labels are not tied to them, so they have no accessible name.
 */
const timeFields = (page: Page) =>
  sheet(page).locator('input[type="datetime-local"]');
const localDateTime = (date: Date) => format(date, "yyyy-MM-dd'T'HH:mm");

const escapeRegExp = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Matches text that holds these strings in this order. */
const inOrder = (...parts: string[]) =>
  new RegExp(parts.map(escapeRegExp).join("[\\s\\S]*"));

async function openLocationSheet(page: Page) {
  await locationPanel(page)
    .getByRole("button", { name: "Update Location", exact: true })
    .click();
  await expect(sheet(page)).toBeVisible();
}

async function searchBeds(page: Page, text: string) {
  await sheet(page).getByPlaceholder("Search location").fill(text);
}

async function pickBed(page: Page, name: string) {
  await searchBeds(page, name);
  await bedRadio(page, name).click();
  await expect(sheet(page).getByText(`Selected bed: ${name}`)).toBeVisible();
}

async function openHistoryTab(page: Page) {
  await sheet(page).getByRole("tab", { name: "Location History" }).click();
  await expect(historyTab(page)).toBeVisible();
}

interface BedState {
  operational_status: string;
  current_encounter: { id: string } | null;
}

const readBed = (facilityId: string, bedId: string) =>
  apiRequest<BedState>(`/api/v1/facility/${facilityId}/location/${bedId}/`);

/** The encounter's bed stays, as the API returns them. */
async function bedStays(encounterId: string) {
  const { location_history } = await getEncounter(encounterId);
  return location_history.map(({ location, status }) => ({
    bed: location.id,
    status,
  }));
}

/**
 * A bed under `parentId` that the encounter holds, as the bed picker leaves
 * it: an active stay, and the bed marked occupied.
 */
async function occupiedBed(
  request: APIRequestContext,
  facilityId: string,
  parentId: string,
  encounterId: string,
  name: string,
) {
  const bed = await createLocation(request, facilityId, {
    name,
    form: "bd",
    parent: parentId,
    operationalStatus: "O",
  });
  await assignLocationToEncounter(request, facilityId, bed.id, encounterId);
  return bed;
}

const bedTile = (page: Page, name: string) =>
  page
    .locator('[data-cy="bed-board"] [data-cy="bed-tile"]')
    .filter({ has: page.getByText(name, { exact: true }) });

async function openBedBoard(
  page: Page,
  facilityId: string,
  locationId: string,
) {
  await page.goto(`/facility/${facilityId}/encounters/locations/${locationId}`);
}

test.describe("Assign an encounter location", () => {
  let encounter: LifecycleEncounter;

  test.beforeEach(async () => {
    encounter = await createLifecycleEncounter({ encounterClass: "imp" });
  });

  test("assigns a bed and shows it on the encounter, in Location History and on the bed board", async ({
    page,
    request,
  }) => {
    const {
      root,
      beds: [bed],
    } = await createLocationHierarchy(request, encounter.facilityId, {
      beds: 1,
    });
    const { patient } = await getEncounter(encounter.encounterId);

    await test.step("Before: no location and no history", async () => {
      await openEncounter(page, encounter);
      await expect(
        locationPanel(page).getByText("No location associated"),
      ).toBeVisible();
      await locationPanel(page)
        .getByRole("button", { name: "View History" })
        .click();
      await expect(
        historyTab(page).getByText("No location history available"),
      ).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(sheet(page)).toBeHidden();
    });

    await test.step("Pick the bed and assign it now", async () => {
      await openLocationSheet(page);
      await expect(
        assignTab(page).getByText("Locations under my care"),
      ).toBeVisible();
      await expect(sheetButton(page, "Assign Bed Now")).toBeDisabled();
      await pickBed(page, bed.name);
      await sheetButton(page, "Assign Bed Now").click();
      await expect(
        sheet(page).getByText("Patient's Next Location"),
      ).toBeVisible();
      await expect(timeFields(page)).toHaveCount(1);
      await sheetButton(page, "Save").click();
      await expectAndDismissToast(page, BED_ASSIGNED);
    });

    await test.step("The sheet shows the current bed and its actions", async () => {
      await expect(assignTab(page)).toHaveText(
        inOrder("Patient's Current Location", "Active", root.name, bed.name),
      );
      for (const name of [
        "Complete Patient Stay",
        "Move to Another Bed",
        "Add Another Bed",
      ]) {
        await expect(sheetButton(page, name)).toBeVisible();
      }
      await openHistoryTab(page);
      await expect(historyTab(page)).toHaveText(inOrder(root.name, bed.name));
      await expect(
        historyTab(page).getByText("No location history available"),
      ).toHaveCount(0);
    });

    await test.step("The Location panel and the details bar show the bed", async () => {
      await page.keyboard.press("Escape");
      await expect(sheet(page)).toBeHidden();
      await expect(locationPanel(page)).toHaveText(
        inOrder("Location", root.name, bed.name),
      );
      await expect(
        encounterRegion(page).getByText(bed.name, { exact: true }),
      ).toBeVisible();
      await page.reload();
      await expect(
        locationPanel(page).getByText(bed.name, { exact: true }),
      ).toBeVisible();
    });

    await test.step("The bed is occupied by the patient", async () => {
      const saved = await readBed(encounter.facilityId, bed.id);
      expect(saved.operational_status).toBe("O");
      expect(saved.current_encounter?.id).toBe(encounter.encounterId);
      await openBedBoard(page, encounter.facilityId, root.id);
      await expect(bedTile(page, bed.name)).toHaveAttribute(
        "data-state",
        "patient",
      );
      await expect(
        bedTile(page, bed.name).getByRole("heading", { name: patient.name }),
      ).toBeVisible();
    });

    await test.step("The encounter card names the bed", async () => {
      await page.goto(
        `/facility/${encounter.facilityId}/encounters/patients/all?patient_filter=${encounter.patientId}`,
      );
      const card = page.locator('[data-cy="encounter-card"]');
      await expect(card).toHaveCount(1);
      await expect(card.getByText(bed.name, { exact: true })).toBeVisible();
      await expect(card.getByText("No bed", { exact: true })).toHaveCount(0);
    });
  });

  test("moves to another bed, keeping the old one with Bed Hold and freeing it without", async ({
    page,
    request,
  }) => {
    const { facilityId, encounterId } = encounter;
    const {
      root,
      beds: [bedB, bedC],
    } = await createLocationHierarchy(request, facilityId, { beds: 2 });
    const bedA = await occupiedBed(
      request,
      facilityId,
      root.id,
      encounterId,
      `${root.name} Bed A`,
    );
    await openEncounter(page, encounter);
    await openLocationSheet(page);
    const bedHold = sheet(page).getByRole("checkbox", { name: "Bed Hold" });

    await test.step("Move to Bed B with Bed Hold", async () => {
      await expect(assignTab(page)).toHaveText(
        inOrder("Patient's Current Location", bedA.name),
      );
      await sheetButton(page, "Move to Another Bed").click();
      await pickBed(page, bedB.name);
      // A move assigns the bed now: no plan or reservation.
      await expect(sheetButton(page, "Schedule for later")).toHaveCount(0);
      await expect(sheetButton(page, "Add Reserved Bed")).toHaveCount(0);
      await sheetButton(page, "Assign Bed Now").click();
      await expect(bedHold).not.toBeChecked();
      await expect(
        sheet(page).getByText(
          "Keep this location active as a linked, billable location.",
        ),
      ).toBeVisible();
      await bedHold.click();
      await expect(bedHold).toBeChecked();
      await sheetButton(page, "Save").click();
      await expectAndDismissToast(page, BED_ASSIGNED);
    });

    await test.step("Bed B is current; Bed A is held under Linked Locations", async () => {
      await expect(assignTab(page)).toHaveText(
        inOrder(
          "Patient's Current Location",
          bedB.name,
          "Linked Locations",
          "Reserved",
          bedA.name,
        ),
      );
      expect(await bedStays(encounterId)).toEqual(
        expect.arrayContaining([
          { bed: bedA.id, status: "reserved" },
          { bed: bedB.id, status: "active" },
        ]),
      );
      expect((await readBed(facilityId, bedA.id)).operational_status).toBe("O");
    });

    await test.step("Move to Bed C without Bed Hold", async () => {
      await sheetButton(page, "Move to Another Bed").click();
      await pickBed(page, bedC.name);
      await sheetButton(page, "Assign Bed Now").click();
      await expect(bedHold).not.toBeChecked();
      await sheetButton(page, "Save").click();
      await expectAndDismissToast(page, BED_ASSIGNED);
    });

    await test.step("Bed B is freed; Bed A stays held", async () => {
      await expect(assignTab(page)).toHaveText(
        inOrder(
          "Patient's Current Location",
          bedC.name,
          "Linked Locations",
          bedA.name,
        ),
      );
      await expect(assignTab(page)).not.toContainText(bedB.name);
      const freed = await readBed(facilityId, bedB.id);
      expect(freed.operational_status).toBe("U");
      expect(freed.current_encounter).toBeNull();
    });

    await test.step("Location History lists every stay, newest first", async () => {
      await openHistoryTab(page);
      await expect(historyTab(page)).toHaveText(
        inOrder(bedC.name, bedB.name, bedA.name),
      );
      expect(await bedStays(encounterId)).toEqual(
        expect.arrayContaining([
          { bed: bedA.id, status: "reserved" },
          { bed: bedB.id, status: "completed" },
          { bed: bedC.id, status: "active" },
        ]),
      );
    });

    await test.step("The bed board shows held, free and occupied beds", async () => {
      await openBedBoard(page, facilityId, root.id);
      await expect(bedTile(page, bedC.name)).toHaveAttribute(
        "data-state",
        "patient",
      );
      await expect(bedTile(page, bedB.name)).toHaveAttribute(
        "data-state",
        "free",
      );
      await expect(bedTile(page, bedA.name)).toHaveAttribute(
        "data-state",
        "reserved",
      );
    });

    await test.step("Bed B can be picked again, the held Bed A cannot", async () => {
      await openEncounter(page, encounter);
      await openLocationSheet(page);
      await sheetButton(page, "Add Another Bed").first().click();
      await searchBeds(page, root.name);
      await expect(bedRadio(page, bedB.name)).toBeEnabled();
      await expect(bedRadio(page, bedA.name)).toBeDisabled();
      await expect(bedRadio(page, bedC.name)).toBeDisabled();
    });
  });

  test("completes a stay, and removes a stay marked as an error", async ({
    page,
    request,
  }) => {
    const { facilityId, encounterId } = encounter;
    const { root } = await createLocationHierarchy(request, facilityId);
    const first = await occupiedBed(
      request,
      facilityId,
      root.id,
      encounterId,
      `${root.name} First Bed`,
    );
    await openEncounter(page, encounter);
    await openLocationSheet(page);

    await test.step("Complete Patient Stay asks for the end time", async () => {
      await sheetButton(page, "Complete Patient Stay").click();
      await expect(sheet(page).getByText("End Time").first()).toBeVisible();
      await expect(timeFields(page)).toHaveCount(1);
      await sheetButton(page, "Complete").click();
      await expectAndDismissToast(page, BED_ASSIGNED);
    });

    await test.step("The stay is completed and the bed freed", async () => {
      await expect(
        assignTab(page).getByText("Locations under my care"),
      ).toBeVisible();
      await expect(
        assignTab(page).getByText("Patient's Current Location"),
      ).toHaveCount(0);
      expect(await bedStays(encounterId)).toEqual([
        { bed: first.id, status: "completed" },
      ]);
      const freed = await readBed(facilityId, first.id);
      expect(freed.operational_status).toBe("U");
      expect(freed.current_encounter).toBeNull();
      await openHistoryTab(page);
      await expect(historyTab(page)).toContainText(first.name);
      await page.keyboard.press("Escape");
      await expect(
        locationPanel(page).getByText("No location associated"),
      ).toBeVisible();
    });

    const second = await occupiedBed(
      request,
      facilityId,
      root.id,
      encounterId,
      `${root.name} Second Bed`,
    );

    await test.step("Mark as error asks first; Cancel keeps the stay", async () => {
      await page.reload();
      await openLocationSheet(page);
      await expect(assignTab(page)).toHaveText(
        inOrder("Patient's Current Location", second.name),
      );
      // The ⋮ menu of the card: an icon button without a name.
      await assignTab(page).getByRole("button", { expanded: false }).click();
      await page.getByRole("menuitem", { name: "Mark as error" }).click();
      await expect(prompt(page)).toContainText(
        "Are you sure you want to mark the active bed assignment as an error?",
      );
      await prompt(page).getByRole("button", { name: "Cancel" }).click();
      await expect(prompt(page)).toBeHidden();
      await expect(
        assignTab(page).getByText(second.name, { exact: true }),
      ).toBeVisible();
      expect(await bedStays(encounterId)).toHaveLength(2);
    });

    await test.step("Confirm removes the stay and frees the bed", async () => {
      await assignTab(page).getByRole("button", { expanded: false }).click();
      await page.getByRole("menuitem", { name: "Mark as error" }).click();
      await prompt(page)
        .getByRole("button", { name: /^Confirm/ })
        .click();
      await expectAndDismissToast(page, BED_ASSIGNED);
      await expect(
        assignTab(page).getByText("Locations under my care"),
      ).toBeVisible();
      expect(await bedStays(encounterId)).toEqual([
        { bed: first.id, status: "completed" },
      ]);
      const freed = await readBed(facilityId, second.id);
      expect(freed.operational_status).toBe("U");
      expect(freed.current_encounter).toBeNull();
      await openHistoryTab(page);
      await expect(historyTab(page)).toContainText(first.name);
      await expect(historyTab(page)).not.toContainText(second.name);
    });
  });

  test("schedules a bed for later, refuses an end before the start, and cancels the plan", async ({
    page,
    request,
  }) => {
    const { facilityId, encounterId } = encounter;
    const {
      beds: [bed],
    } = await createLocationHierarchy(request, facilityId, { beds: 1 });
    await openEncounter(page, encounter);
    await openLocationSheet(page);

    await test.step("Schedule for later asks for a start and an end", async () => {
      await pickBed(page, bed.name);
      await sheetButton(page, "Schedule for later").click();
      await expect(
        sheet(page).getByText("Patient's Next Location"),
      ).toBeVisible();
      await expect(timeFields(page)).toHaveCount(2);
    });

    const start = new Date(await timeFields(page).first().inputValue());

    await test.step("An end before the start is refused", async () => {
      await timeFields(page)
        .nth(1)
        .fill(localDateTime(subHours(start, 1)));
      await sheetButton(page, "Save").click();
      await expectAndDismissToast(page, "End time cannot be before start time");
      await expect(sheetButton(page, "Save")).toBeVisible();
      expect(await bedStays(encounterId)).toEqual([]);
    });

    await test.step("A later end saves the plan", async () => {
      await timeFields(page)
        .nth(1)
        .fill(localDateTime(addHours(start, 2)));
      await sheetButton(page, "Save").click();
      await expectAndDismissToast(page, BED_ASSIGNED);
      await expect(assignTab(page)).toHaveText(
        inOrder("Planned Location", "Planned", bed.name),
      );
      await expect(sheetButton(page, "Assign Bed Now")).toBeVisible();
      expect(await bedStays(encounterId)).toEqual([
        { bed: bed.id, status: "planned" },
      ]);
    });

    await test.step("Cancel Plan asks first, then removes the plan", async () => {
      await assignTab(page).getByRole("button", { expanded: false }).click();
      await page.getByRole("menuitem", { name: "Cancel Plan" }).click();
      await expect(prompt(page)).toContainText(
        "Are you sure you want to cancel the planned bed assignment?",
      );
      await prompt(page)
        .getByRole("button", { name: /^Confirm/ })
        .click();
      await expectAndDismissToast(page, BED_ASSIGNED);
      await expect(
        assignTab(page).getByText("Locations under my care"),
      ).toBeVisible();
      expect(await bedStays(encounterId)).toEqual([]);
      expect((await readBed(facilityId, bed.id)).operational_status).toBe("U");
      await openHistoryTab(page);
      await expect(
        historyTab(page).getByText("No location history available"),
      ).toBeVisible();
    });
  });

  test("an occupied bed cannot be picked, and a discharging patient's bed asks first", async ({
    page,
    request,
  }) => {
    const { facilityId } = encounter;
    const {
      root,
      beds: [free],
    } = await createLocationHierarchy(request, facilityId, { beds: 1 });
    const other = await createLifecycleEncounter({ encounterClass: "imp" });
    const occupied = await occupiedBed(
      request,
      facilityId,
      root.id,
      other.encounterId,
      `${root.name} Occupied Bed`,
    );
    const leaving = await createLifecycleEncounter({ encounterClass: "imp" });
    const discharging = await occupiedBed(
      request,
      facilityId,
      root.id,
      leaving.encounterId,
      `${root.name} Discharging Bed`,
    );
    await setEncounterStatus(leaving.encounterId, "discharged");

    await openEncounter(page, encounter);
    await openLocationSheet(page);
    await searchBeds(page, root.name);

    await test.step("The occupied bed is dimmed and cannot be picked", async () => {
      await expect(bedRadio(page, free.name)).toBeEnabled();
      await expect(bedRadio(page, free.name)).toHaveAccessibleName(
        `Bed Available and unselected ${free.name}`,
      );
      await expect(bedRadio(page, occupied.name)).toBeDisabled();
      await expect(bedRadio(page, occupied.name)).toHaveAccessibleName(
        `Bed Unavailable and unselected ${occupied.name}`,
      );
      await expect(bedRadio(page, discharging.name)).toBeEnabled();
    });

    await test.step("The discharging patient's bed asks first", async () => {
      await bedRadio(page, discharging.name).click();
      await expect(prompt(page)).toContainText("Confirm Selection");
      await expect(prompt(page)).toContainText(
        "The patient in this bed is being discharged. This bed will be available soon.",
      );
      await prompt(page).getByRole("button", { name: "Cancel" }).click();
      await expect(sheet(page).getByText(/^Selected bed:/)).toHaveCount(0);

      await bedRadio(page, discharging.name).click();
      await prompt(page)
        .getByRole("button", { name: /^Proceed/ })
        .click();
      await expect(
        sheet(page).getByText(`Selected bed: ${discharging.name}`),
      ).toBeVisible();
    });

    await test.step("Show Available Beds Only hides both held beds", async () => {
      await sheet(page)
        .getByRole("switch", { name: "Show Available Beds Only" })
        .click();
      await expect(bedRadio(page, free.name)).toBeVisible();
      await expect(bedRadio(page, occupied.name)).toHaveCount(0);
      await expect(bedRadio(page, discharging.name)).toHaveCount(0);
    });
  });

  test("closing the encounter frees the bed and leaves only Location History", async ({
    page,
    request,
  }) => {
    const { facilityId, encounterId } = encounter;
    const { root } = await createLocationHierarchy(request, facilityId);
    const bed = await occupiedBed(
      request,
      facilityId,
      root.id,
      encounterId,
      `${root.name} Last Bed`,
    );
    await setEncounterStatus(encounterId, "completed");

    await test.step("The backend frees the bed and completes the stay", async () => {
      const freed = await readBed(facilityId, bed.id);
      expect(freed.operational_status).toBe("U");
      expect(freed.current_encounter).toBeNull();
      expect(await bedStays(encounterId)).toEqual([
        { bed: bed.id, status: "completed" },
      ]);
    });

    await test.step("The panel keeps the last bed, with history only", async () => {
      await openEncounter(page, encounter);
      await expect(statusBadge(page)).toHaveAccessibleName(
        "Status History: Completed",
      );
      await expect(
        locationPanel(page).getByText(bed.name, { exact: true }),
      ).toBeVisible();
      await expect(
        locationPanel(page).getByRole("button", { name: "Update Location" }),
      ).toHaveCount(0);
      await locationPanel(page)
        .getByRole("button", { name: "View History" })
        .click();
      await expect(sheet(page).getByRole("tab")).toHaveText([
        "Location History",
      ]);
      await expect(historyTab(page)).toContainText(bed.name);
      await page.keyboard.press("Escape");
      await expect(sheet(page)).toBeHidden();
    });

    await test.step("Encounter Actions offers Location History only", async () => {
      const actions = await openEncounterActions(page);
      await expect(encounterAction(actions, "Location History")).toBeVisible();
      await expect(encounterAction(actions, "Assign Location")).toHaveCount(0);
      await page.keyboard.press("Escape");
    });

    await test.step("The bed is free on the bed board and for others", async () => {
      await openBedBoard(page, facilityId, root.id);
      await expect(bedTile(page, bed.name)).toHaveAttribute(
        "data-state",
        "free",
      );
      const next = await createLifecycleEncounter({ encounterClass: "imp" });
      await openEncounter(page, next);
      await openLocationSheet(page);
      await searchBeds(page, bed.name);
      await expect(bedRadio(page, bed.name)).toBeEnabled();
    });
  });

  test("a nurse's bed change is refused and nothing is saved", async ({
    browser,
    request,
  }) => {
    const { facilityId } = encounter;
    const department = await createDepartment(request, facilityId);
    const nurseEncounter = await createLifecycleEncounter({
      encounterClass: "imp",
      organizations: [department.id],
    });
    const {
      root,
      beds: [bed],
    } = await createLocationHierarchy(request, facilityId, { beds: 1 });
    await linkLocationToDepartment(request, facilityId, root.id, department.id);
    // A Nurse may update the encounter, but not mark the bed occupied.
    const nurse = await createRoleUser({
      role: "Nurse",
      facilityOrganizationId: department.id,
    });
    const { context, page } = await newSignedInPage(browser, nurse);
    try {
      await openEncounter(page, nurseEncounter);
      await openLocationSheet(page);
      await pickBed(page, bed.name);
      await sheetButton(page, "Assign Bed Now").click();
      await sheetButton(page, "Save").click();
      await expectToast(
        page,
        "You do not have permission to update this location",
      );
      await expect(page.getByText(BED_ASSIGNED)).toHaveCount(0);
      await expect(
        sheet(page).getByText("Patient's Next Location"),
      ).toBeVisible();
      expect(await bedStays(nurseEncounter.encounterId)).toEqual([]);
      const unchanged = await readBed(facilityId, bed.id);
      expect(unchanged.operational_status).toBe("U");
      expect(unchanged.current_encounter).toBeNull();
    } finally {
      await context.close();
    }
  });
});
