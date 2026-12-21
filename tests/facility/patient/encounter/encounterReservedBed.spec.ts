import { expect, type Page, test } from "@playwright/test";
import { format, subHours, subMinutes } from "date-fns";
import {
  createLifecycleEncounter,
  getEncounter,
  type LifecycleEncounter,
  openEncounter,
} from "tests/facility/patient/encounter/encounterLifecycle";
import {
  assignLocationToEncounter,
  createLocation,
  createLocationHierarchy,
} from "tests/helper/locations";
import { expectAndDismissToast } from "tests/helper/ui";

test.use({ storageState: "tests/.auth/facilityAdmin.json" });

// Reserving another bed for a patient who is on a bed, as a facility admin,
// against the real backend (flows/clinical/encounter/assign-encounter-location):
// Add Another Bed > a bed > Add Reserved Bed keeps the current bed and lists
// the new one under Linked Locations as Reserved; its start may not be
// before the encounter's start; Assign Bed Now makes a reserved bed the
// current one; Mark as error removes another reserved bed. The encounter
// and its beds are this test's own.

const BED_ASSIGNED = "Bed Assigned Successfully";

const sheet = (page: Page) =>
  page.getByRole("dialog", { name: "Update Location" });
const assignTab = (page: Page) =>
  sheet(page).getByRole("tabpanel", { name: "Assign Location" });
const sheetButton = (page: Page, name: string) =>
  sheet(page).getByRole("button", { name, exact: true });
const bedRadio = (page: Page, name: string) =>
  sheet(page).getByRole("radio", {
    name: new RegExp(`(^|\\s)${escapeRegExp(name)}$`),
  });
const timeFields = (page: Page) =>
  sheet(page).locator('input[type="datetime-local"]');
const localDateTime = (date: Date) => format(date, "yyyy-MM-dd'T'HH:mm");

function escapeRegExp(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
/** Matches text that holds these strings in this order. */
const inOrder = (...parts: string[]) =>
  new RegExp(parts.map(escapeRegExp).join("[\\s\\S]*"));

/** The card of a bed in the sheet's overview, with its buttons and ⋮ menu. */
const bedCard = (page: Page, name: string) =>
  assignTab(page)
    .locator("div")
    .filter({ has: page.getByText(name, { exact: true }) })
    .filter({ has: page.getByRole("button", { name: "Assign Bed Now" }) })
    .last();

async function openLocationSheet(page: Page) {
  await page
    .getByRole("region", { name: "Location", exact: true })
    .getByRole("button", { name: "Update Location", exact: true })
    .click();
  await expect(sheet(page)).toBeVisible();
}

async function pickBed(page: Page, name: string) {
  await sheet(page).getByPlaceholder("Search location").fill(name);
  await bedRadio(page, name).click();
  await expect(sheet(page).getByText(`Selected bed: ${name}`)).toBeVisible();
}

/** Add Another Bed > the bed > Add Reserved Bed; leaves the start time open. */
async function startReserving(page: Page, name: string) {
  await sheetButton(page, "Add Another Bed").first().click();
  await pickBed(page, name);
  // Adding a bed keeps the current one: there is no Assign Bed Now here.
  await expect(sheetButton(page, "Assign Bed Now")).toHaveCount(0);
  await sheetButton(page, "Add Reserved Bed").click();
  await expect(timeFields(page)).toHaveCount(1);
}

interface BedStay {
  bed: string;
  status: string;
}

/** The encounter's bed stays, as the API returns them. */
async function bedStays(encounterId: string): Promise<BedStay[]> {
  const { location_history } = (await getEncounter(encounterId)) as {
    location_history: { location: { id: string }; status: string }[];
  };
  return location_history.map(({ location, status }) => ({
    bed: location.id,
    status,
  }));
}

test.describe("Reserve another bed", () => {
  let encounter: LifecycleEncounter;

  test.beforeEach(async () => {
    encounter = await createLifecycleEncounter({
      encounterClass: "imp",
      start: subHours(new Date(), 2),
    });
  });

  test("reserves beds beside the current one, promotes one and marks another as an error", async ({
    page,
    request,
  }) => {
    const { facilityId, encounterId } = encounter;
    const {
      root,
      beds: [bedB, bedC],
    } = await createLocationHierarchy(request, facilityId, { beds: 2 });
    const bedA = await createLocation(request, facilityId, {
      name: `${root.name} Bed A`,
      form: "bd",
      parent: root.id,
      operationalStatus: "O",
    });
    await assignLocationToEncounter(request, facilityId, bedA.id, encounterId, {
      start: subHours(new Date(), 1),
    });
    const encounterStart = new Date(
      (await getEncounter(encounterId)).period.start!,
    );

    await openEncounter(page, encounter);
    await openLocationSheet(page);
    await expect(assignTab(page)).toHaveText(
      inOrder("Patient's Current Location", bedA.name),
    );

    await test.step("A reserved bed may not start before the encounter", async () => {
      await startReserving(page, bedB.name);
      await timeFields(page).fill(
        localDateTime(subMinutes(encounterStart, 30)),
      );
      await sheetButton(page, "Save").click();
      await expectAndDismissToast(page, /^Date must be on or after /);
      await expect(sheetButton(page, "Save")).toBeVisible();
      expect(await bedStays(encounterId)).toEqual([
        { bed: bedA.id, status: "active" },
      ]);
    });

    await test.step("Add Reserved Bed lists Bed B under Linked Locations; Bed A stays current", async () => {
      await timeFields(page).fill(localDateTime(new Date()));
      await sheetButton(page, "Save").click();
      await expectAndDismissToast(page, BED_ASSIGNED);
      await expect(assignTab(page)).toHaveText(
        inOrder(
          "Patient's Current Location",
          bedA.name,
          "Linked Locations",
          "Reserved",
          bedB.name,
        ),
      );
      expect(await bedStays(encounterId)).toEqual(
        expect.arrayContaining([
          { bed: bedA.id, status: "active" },
          { bed: bedB.id, status: "reserved" },
        ]),
      );
    });

    await test.step("Reserve Bed C too", async () => {
      await startReserving(page, bedC.name);
      await sheetButton(page, "Save").click();
      await expectAndDismissToast(page, BED_ASSIGNED);
      // The newest reserved bed is listed first.
      await expect(assignTab(page)).toHaveText(
        inOrder(
          "Patient's Current Location",
          bedA.name,
          "Linked Locations",
          bedC.name,
          bedB.name,
        ),
      );
    });

    await test.step("Assign Bed Now on Bed B makes it the current bed", async () => {
      await bedCard(page, bedB.name)
        .getByRole("button", { name: "Assign Bed Now", exact: true })
        .click();
      await expect(
        sheet(page).getByRole("heading", { name: "Assign Reserved Bed Now" }),
      ).toBeVisible();
      // Without Bed Hold, Bed A is released.
      await expect(
        sheet(page).getByRole("checkbox", { name: "Bed Hold" }),
      ).not.toBeChecked();
      await sheetButton(page, "Save").click();
      await expectAndDismissToast(page, BED_ASSIGNED);
      await expect(assignTab(page)).toHaveText(
        inOrder("Patient's Current Location", bedB.name),
      );
      const stays = await bedStays(encounterId);
      expect(stays).toContainEqual({ bed: bedB.id, status: "active" });
      expect(stays).toContainEqual({ bed: bedC.id, status: "reserved" });
      expect(stays).toContainEqual({ bed: bedA.id, status: "completed" });
    });

    await test.step("Mark as error on reserved Bed C asks first, then removes it", async () => {
      await bedCard(page, bedC.name)
        .getByRole("button", { expanded: false })
        .last()
        .click();
      await page.getByRole("menuitem", { name: "Mark as error" }).click();
      const prompt = page.getByRole("alertdialog");
      await expect(prompt).toBeVisible();
      await prompt.getByRole("button", { name: /^Confirm/ }).click();
      await expectAndDismissToast(page, BED_ASSIGNED);
      await expect(assignTab(page)).not.toContainText(bedC.name);
      const stays = await bedStays(encounterId);
      expect(stays.map(({ bed }) => bed)).not.toContain(bedC.id);
      expect(stays).toContainEqual({ bed: bedB.id, status: "active" });
    });

    await test.step("The bed board shows Bed B occupied and Beds A and C free", async () => {
      await page.goto(
        `/facility/${facilityId}/encounters/locations/${root.id}`,
      );
      const tile = (name: string) =>
        page
          .locator('[data-cy="bed-board"] [data-cy="bed-tile"]')
          .filter({ has: page.getByText(name, { exact: true }) });
      await expect(tile(bedB.name)).toHaveAttribute("data-state", "patient");
      await expect(tile(bedA.name)).toHaveAttribute("data-state", "free");
      await expect(tile(bedC.name)).toHaveAttribute("data-state", "free");
    });
  });
});
