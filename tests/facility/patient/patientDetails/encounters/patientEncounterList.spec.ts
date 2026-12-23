import { expect, type Locator, type Page, test } from "@playwright/test";
import { retryOnCreateLock } from "tests/helper/createLock";
import { createFacility } from "tests/helper/facilitySeed";
import { createTestPatient } from "tests/helper/patient";
import { apiRequest } from "tests/helper/roleUser";
import { getFacilityId } from "tests/support/facilityId";

// The case is about the facility's Nurse.
test.use({ storageState: "tests/.auth/nurse.json" });

interface EncounterSeed {
  facility: "fixture" | "other";
  encounterClass: string;
  priority: string;
  status: string;
  classLabel: string;
  priorityLabel: string;
  statusLabel: string;
  /** Days before now that it started; it ends an hour later unless open. */
  startedDaysAgo: number;
  open?: boolean;
}

// Oldest first, as they are created. The list shows the newest first.
const SEEDS: EncounterSeed[] = [
  {
    facility: "fixture",
    encounterClass: "amb",
    priority: "routine",
    status: "completed",
    classLabel: "Ambulatory",
    priorityLabel: "Routine",
    statusLabel: "Completed",
    startedDaysAgo: 6,
  },
  {
    facility: "fixture",
    encounterClass: "imp",
    priority: "urgent",
    status: "discharged",
    classLabel: "Inpatient",
    priorityLabel: "Urgent",
    statusLabel: "Discharged",
    startedDaysAgo: 5,
  },
  {
    facility: "fixture",
    encounterClass: "emer",
    priority: "stat",
    status: "completed",
    classLabel: "Emergency",
    priorityLabel: "Stat",
    statusLabel: "Completed",
    startedDaysAgo: 4,
  },
  {
    facility: "other",
    encounterClass: "amb",
    priority: "routine",
    status: "completed",
    classLabel: "Ambulatory",
    priorityLabel: "Routine",
    statusLabel: "Completed",
    startedDaysAgo: 3,
  },
  {
    facility: "fixture",
    encounterClass: "obsenc",
    priority: "urgent",
    status: "completed",
    classLabel: "Observation",
    priorityLabel: "Urgent",
    statusLabel: "Completed",
    startedDaysAgo: 2,
  },
  {
    facility: "fixture",
    encounterClass: "amb",
    priority: "routine",
    status: "in_progress",
    classLabel: "Ambulatory",
    priorityLabel: "Routine",
    statusLabel: "In Progress",
    startedDaysAgo: 1,
    open: true,
  },
];

const DAY = 24 * 60 * 60 * 1000;

const encounterCards = (page: Page) =>
  page
    .getByRole("listitem")
    .filter({ has: page.getByRole("link", { name: "View Encounter" }) });

/** The value under a label ("Start date", "Facility", …) on a card. */
const cardValue = (card: Locator, label: string) =>
  card
    .getByText(label, { exact: true })
    .locator("xpath=following-sibling::*[1]");

test.describe("A patient's Encounters tab", () => {
  test("lists encounters newest first, five a page, and opens each, also another facility's", async ({
    page,
    request,
  }) => {
    test.slow();
    const facilityId = getFacilityId();
    const other = await createFacility(request);
    const patientId = await createTestPatient("Encounter List");
    const encounters: (EncounterSeed & { id: string; facilityName: string })[] =
      [];
    const fixtureFacility = await apiRequest<{ name: string }>(
      `/api/v1/facility/${facilityId}/`,
    );
    for (const seed of SEEDS) {
      const start = new Date(Date.now() - seed.startedDaysAgo * DAY);
      const end = new Date(start.getTime() + 60 * 60 * 1000);
      const { id } = await retryOnCreateLock(() =>
        apiRequest<{ id: string }>("/api/v1/encounter/", {
          body: {
            patient: patientId,
            facility: seed.facility === "other" ? other.id : facilityId,
            status: seed.status,
            encounter_class: seed.encounterClass,
            priority: seed.priority,
            period: {
              start: start.toISOString(),
              ...(!seed.open && { end: end.toISOString() }),
            },
            organizations: [],
          },
        }),
      );
      encounters.push({
        ...seed,
        id,
        facilityName:
          seed.facility === "other" ? other.name : fixtureFacility.name,
      });
    }
    const newestFirst = [...encounters].reverse();

    /** Checks the cards of a page against the encounters they show. */
    const expectCards = async (expected: typeof encounters) => {
      const cards = encounterCards(page);
      await expect(cards).toHaveCount(expected.length);
      for (const [index, encounter] of expected.entries()) {
        const card = cards.nth(index);
        await expect(card.getByText(encounter.classLabel)).toBeVisible();
        await expect(
          card.getByText(encounter.priorityLabel, { exact: true }),
        ).toBeVisible();
        await expect(
          card.getByText(encounter.statusLabel, { exact: true }),
        ).toBeVisible();
        await expect(cardValue(card, "Start date")).not.toBeEmpty();
        if (encounter.open) {
          await expect(cardValue(card, "End date")).toHaveText("Ongoing...");
        } else {
          await expect(cardValue(card, "End date")).not.toHaveText(
            "Ongoing...",
          );
        }
        await expect(cardValue(card, "Facility")).toHaveText(
          encounter.facilityName,
        );
        await expect(
          card.getByRole("link", { name: "View Encounter" }),
        ).toHaveAttribute(
          "href",
          `/facility/${facilityId}/patient/${patientId}/encounter/${encounter.id}/updates`,
        );
      }
    };

    const openTab = async (pageNumber?: number) => {
      await page.goto(
        `/facility/${facilityId}/patient/${patientId}/encounters${pageNumber ? `?page=${pageNumber}` : ""}`,
      );
      await expect(encounterCards(page).first()).toBeVisible();
    };

    await test.step("The first page shows the five newest", async () => {
      await openTab();
      await expectCards(newestFirst.slice(0, 5));
      await expect(
        page.getByRole("button", { name: "Go to page 1", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Go to page 2", exact: true }),
      ).toBeVisible();
    });

    await test.step("Page 2 shows the oldest", async () => {
      await page
        .getByRole("button", { name: "Go to page 2", exact: true })
        .click();
      await expect(page).toHaveURL(
        (url) => url.searchParams.get("page") === "2",
      );
      await expectCards(newestFirst.slice(5));
    });

    for (const encounter of newestFirst) {
      const pageNumber = newestFirst.indexOf(encounter) < 5 ? 1 : 2;

      await test.step(`View Encounter opens the ${encounter.classLabel} encounter at ${encounter.facility === "other" ? "the other facility" : "this facility"} (page ${pageNumber})`, async () => {
        await openTab(pageNumber);
        await encounterCards(page)
          .filter({ has: page.locator(`a[href*="${encounter.id}"]`) })
          .getByRole("link", { name: "View Encounter" })
          .click();
        await expect(page).toHaveURL(
          (url) =>
            url.pathname ===
            `/facility/${facilityId}/patient/${patientId}/encounter/${encounter.id}/updates`,
        );
        const header = page.getByRole("region", {
          name: "Encounter",
          exact: true,
        });
        await expect(
          header.getByText(encounter.classLabel, { exact: true }),
        ).toBeVisible();
        await expect(
          header.getByRole("button", {
            name: `Status History: ${encounter.statusLabel}`,
          }),
        ).toBeVisible();
        await expect(
          header.getByText(encounter.priorityLabel, { exact: true }),
        ).toBeVisible();
      });
    }
  });
});
