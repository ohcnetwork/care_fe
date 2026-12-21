import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import { administerViaApi, prescribeViaApi } from "tests/helper/medication";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { getFacilityId } from "tests/support/facilityId";

import {
  atTime,
  chartNow,
  chartRow,
  DOSE_TIME,
  entryCell,
  installChartClock,
  MEDICINES,
  openAdministrationChart,
  SLOT_LABELS,
} from "./administrationHelpers";

test.use({ storageState: "tests/.auth/user.json" });

const THREE_DAYS = { bounds_duration: { value: "3", unit: "d" } };

/** "Dec 03, 2026", as the chart prints an order's date. */
function chartDate(date: Date) {
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "2-digit",
    year: "numeric",
  });
}

test.describe("Medicine administration chart", () => {
  let facilityId: string;
  let patientId: string;
  let encounterId: string;
  let encounterUrl: string;
  // The browser's clock: 14:30, so the current slot is 12 PM – 6 PM.
  let now: Date;

  test.beforeEach(async () => {
    now = chartNow();
    facilityId = getFacilityId();
    ({ patientId, encounterId } = await createQuestionnaireEncounter(
      facilityId,
      { start: atTime(now, 8, 0, -1) },
    ));
    encounterUrl = `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}`;
  });

  async function openChart(page: Page) {
    await installChartClock(page, now);
    await openAdministrationChart(page, encounterUrl);
  }

  /** An order authored at `hours`:00 `dayOffset` days from today. */
  function order(
    medication: (typeof MEDICINES)[keyof typeof MEDICINES],
    {
      hours = 10,
      dayOffset = -1,
      ...options
    }: Partial<Parameters<typeof prescribeViaApi>[0]> & {
      hours?: number;
      dayOffset?: number;
    } = {},
  ) {
    return prescribeViaApi({
      patientId,
      encounterId,
      medication,
      authoredOn: atTime(now, hours, 0, dayOffset).toISOString(),
      bounds: THREE_DAYS,
      ...options,
    });
  }

  test("groups the orders of a medicine, expands its entries and shows status badges", async ({
    page,
  }) => {
    await order(MEDICINES.senna, { note: "First course" });
    await order(MEDICINES.senna, {
      hours: 8,
      dayOffset: 0,
      status: "ended",
      note: "Second course",
    });
    await order(MEDICINES.zinc, { asNeeded: true });
    await order(MEDICINES.apixaban, { status: "ended" });

    const senna = chartRow(page, MEDICINES.senna.display);
    const showDiscontinued = page.getByRole("checkbox", {
      name: "Show discontinued (2)",
    });

    await test.step("Senna is one row with a count of two orders", async () => {
      await openChart(page);
      await expect(senna.getByText("2", { exact: true })).toBeVisible();
      await expect(senna.getByText("Active", { exact: true })).toBeVisible();
      await expect(senna.getByText("PRN", { exact: true })).toHaveCount(0);
      const zinc = chartRow(page, MEDICINES.zinc.display);
      await expect(zinc.getByText("Active", { exact: true })).toBeVisible();
      await expect(zinc.getByText("PRN", { exact: true })).toBeVisible();
    });

    await test.step("A medicine with no running order is hidden until shown", async () => {
      await expect(page.getByText(MEDICINES.apixaban.display)).toHaveCount(0);
      // Both ended orders count: Apixaban's and Senna's second course.
      await expect(showDiscontinued).not.toBeChecked();
      await expect(
        page.getByText("2 discontinued medication(s) hidden"),
      ).toBeVisible();
    });

    await test.step("Expanding Senna lists each order with its date and status", async () => {
      await senna.getByRole("button", { name: "Expand" }).click();
      await expect(
        senna.getByRole("button", { name: "Collapse" }),
      ).toHaveAttribute("aria-expanded", "true");

      const first = entryCell(page, "First course");
      await expect(first).toContainText(
        `Added on: ${chartDate(atTime(now, 10, 0, -1))}`,
      );
      await expect(first.getByText("Active", { exact: true })).toBeVisible();

      const second = entryCell(page, "Second course");
      await expect(second).toContainText(
        `Added on: ${chartDate(atTime(now, 8, 0))}`,
      );
      await expect(second.getByText("Ended", { exact: true })).toBeVisible();
    });

    await test.step("Show discontinued adds the stopped medicine, struck through", async () => {
      await showDiscontinued.check();
      const apixaban = chartRow(page, MEDICINES.apixaban.display);
      await expect(
        apixaban.getByText("Stopped", { exact: true }),
      ).toBeVisible();
      await expect(
        apixaban.getByText(MEDICINES.apixaban.display, { exact: true }),
      ).toHaveCSS("text-decoration-line", "line-through");
      await expect(
        apixaban.getByRole("button", { name: "Administer", exact: true }),
      ).toHaveCount(0);
      await expect(page.getByText("Showing all medications")).toBeVisible();

      await showDiscontinued.uncheck();
      await expect(page.getByText(MEDICINES.apixaban.display)).toHaveCount(0);
    });
  });

  test("moves between slots and stops at the earliest prescription", async ({
    page,
  }) => {
    // Prescribed yesterday at 10:00, which falls in yesterday's morning slot.
    await order(MEDICINES.senna);
    const panel = page.getByRole("tabpanel", { name: "Administration" });
    // The arrows have no accessible name, only an angle icon.
    const previous = panel
      .getByRole("button")
      .filter({ has: page.locator("svg.care-l-angle-left") });
    const next = panel
      .getByRole("button")
      .filter({ has: page.locator("svg.care-l-angle-right") });
    const startsCap = chartRow(page, MEDICINES.senna.display).getByText(
      `Starts ${atTime(now, 10, 0, -1).toLocaleDateString("en-US", {
        month: "short",
        day: "2-digit",
      })}`,
    );

    await test.step("The chart ends at the current slot", async () => {
      await openChart(page);
      await expect(next).toBeDisabled();
      await expect(previous).toBeEnabled();
      await expect(previous).not.toHaveAttribute(
        "title",
        "Cannot view slots before the earliest prescription date",
      );
      // Shown: yesterday evening to this afternoon.
      await expect(page.getByText(SLOT_LABELS.evening)).toBeVisible();
      await expect(page.getByText(SLOT_LABELS.afternoon)).toBeVisible();
      await expect(startsCap).toHaveCount(0);
      await expect(
        chartRow(page, MEDICINES.senna.display).getByRole("button", {
          name: "Administer",
          exact: true,
        }),
      ).toBeVisible();
    });

    await test.step("Going back stops at the slot the medicine started in", async () => {
      await previous.click();
      await expect(next).toBeEnabled();
      // The current slot is no longer shown, and with it its Administer.
      await expect(
        page.getByRole("button", { name: "Administer", exact: true }),
      ).toHaveCount(0);
      await expect(previous).toBeEnabled();

      await previous.click();
      await expect(startsCap).toBeVisible();
      await expect(previous).toBeDisabled();
      await expect(previous).toHaveAttribute(
        "title",
        "Cannot view slots before the earliest prescription date",
      );
    });

    await test.step("Going forward stops at the current slot", async () => {
      await next.click();
      await expect(next).toBeEnabled();
      await next.click();
      await expect(next).toBeDisabled();
      await expect(
        chartRow(page, MEDICINES.senna.display).getByRole("button", {
          name: "Administer",
          exact: true,
        }),
      ).toBeVisible();
    });
  });

  test("search filters the rows and Show discontinued adds stopped medicines", async ({
    page,
  }) => {
    await order(MEDICINES.senna);
    await order(MEDICINES.zinc);
    await order(MEDICINES.apixaban, { status: "ended" });
    const search = page.getByPlaceholder("Search Medication", { exact: true });
    const showDiscontinued = page.getByRole("checkbox", {
      name: "Show discontinued (1)",
    });

    await test.step("Search keeps the matching medicine", async () => {
      await openChart(page);
      await expect(
        page.getByText("1 discontinued medication(s) hidden"),
      ).toBeVisible();
      await search.fill("zinc");
      await expect(chartRow(page, MEDICINES.zinc.display)).toBeVisible();
      await expect(page.getByText(MEDICINES.senna.display)).toHaveCount(0);
      // The hidden count is not shown while searching.
      await expect(
        page.getByText("1 discontinued medication(s) hidden"),
      ).toHaveCount(0);
    });

    await test.step("A stopped medicine matches only once discontinued ones are shown", async () => {
      await search.fill("apixaban");
      await expect(page.getByText("No matches found")).toBeVisible();
      await expect(
        page.getByText("No medications match apixaban"),
      ).toBeVisible();

      await showDiscontinued.check();
      const apixaban = chartRow(page, MEDICINES.apixaban.display);
      await expect(
        apixaban.getByText("Stopped", { exact: true }),
      ).toBeVisible();
      await expect(page.getByText("No matches found")).toHaveCount(0);
    });

    await test.step("A name that matches nothing shows the empty state", async () => {
      const missing = faker.string.alpha(12);
      await search.fill(missing);
      await expect(page.getByText("No matches found")).toBeVisible();
      await expect(
        page.getByText(`No medications match ${missing}`),
      ).toBeVisible();
    });

    await test.step("Clearing the search shows every medicine again", async () => {
      await search.clear();
      for (const medicine of [
        MEDICINES.senna,
        MEDICINES.zinc,
        MEDICINES.apixaban,
      ]) {
        await expect(chartRow(page, medicine.display)).toBeVisible();
      }
      await expect(page.getByText("Showing all medications")).toBeVisible();
    });
  });

  test("a slot shows three doses and counts the rest as +n More", async ({
    page,
  }) => {
    const senna = await order(MEDICINES.senna, { frequency: "QID" });
    for (const minutes of [10, 20, 30, 40]) {
      await administerViaApi({
        patientId,
        encounterId,
        requestId: senna.id,
        start: atTime(now, 12, minutes).toISOString(),
      });
    }

    await test.step("Open the administration chart", async () => {
      await openChart(page);
    });

    await test.step("The slot shows three doses, +1 More and the last dose time", async () => {
      const row = chartRow(page, MEDICINES.senna.display);
      await expect(row.getByRole("button", { name: DOSE_TIME })).toHaveCount(3);
      await expect(row.getByText("+1 More", { exact: true })).toBeVisible();
      // The newest dose, at 12:40, was 1 h 50 min before now.
      await expect(
        page.getByText("Last Modified about 2 hours ago", { exact: true }),
      ).toBeVisible();
      await expect(
        row.getByText("Last administered: about 2 hours ago"),
      ).toBeVisible();
    });
  });
});
