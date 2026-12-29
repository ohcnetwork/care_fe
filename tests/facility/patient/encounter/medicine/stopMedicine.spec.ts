import { prescribeViaApi } from "tests/helper/medication";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { expectAndDismissToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";
import { expect, type Locator, type Page, test } from "tests/test";

import {
  atTime,
  chartNow,
  chartRow,
  entryActions,
  entryCell,
  getOrderViaApi,
  installChartClock,
  MEDICINES,
  openAdministrationChart,
  setOrderStatusViaApi,
} from "./administrationHelpers";

test.use({ storageState: "tests/.auth/user.json" });

const THREE_DAYS = { bounds_duration: { value: "3", unit: "d" } };

test.describe("Stop, hold or complete a medicine", () => {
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

  function order(
    medication: (typeof MEDICINES)[keyof typeof MEDICINES],
    options: { note?: string; hours?: number; dayOffset?: number } = {},
  ) {
    return prescribeViaApi({
      patientId,
      encounterId,
      medication,
      authoredOn: atTime(
        now,
        options.hours ?? 10,
        0,
        options.dayOffset ?? -1,
      ).toISOString(),
      bounds: THREE_DAYS,
      note: options.note,
    });
  }

  async function openChart(page: Page) {
    await installChartClock(page, now);
    await openAdministrationChart(page, encounterUrl);
  }

  /** Opens a row's (or an entry's) "More Actions" menu and returns the menu. */
  async function openStatusMenu(page: Page, trigger: Locator) {
    await trigger.click();
    const menu = page.getByRole("menu", { name: "More Actions" });
    await expect(menu).toBeVisible();
    return menu;
  }

  test("discontinuing a medicine hides its row and removes Administer", async ({
    page,
  }) => {
    const senna = await order(MEDICINES.senna);
    await order(MEDICINES.zinc);
    const row = chartRow(page, MEDICINES.senna.display);
    const confirm = page.getByRole("alertdialog", {
      name: "Discontinue Medication",
    });

    await test.step("The menu offers hold, complete and discontinue", async () => {
      await openChart(page);
      await expect(
        row.getByRole("button", { name: "Administer", exact: true }),
      ).toBeVisible();
      const menu = await openStatusMenu(
        page,
        row.getByRole("button", { name: "More Actions" }),
      );
      await expect(menu.getByRole("menuitem")).toHaveText([
        "Put on hold",
        "Mark as Completed",
        "Discontinue",
      ]);
      await menu.getByRole("menuitem", { name: "Discontinue" }).click();
    });

    await test.step("Cancel leaves the medicine running", async () => {
      await expect(confirm).toContainText(
        `${MEDICINES.senna.display} will be marked as ended. This cannot be undone here.`,
      );
      await confirm.getByRole("button", { name: "Cancel" }).click();
      await expect(confirm).toBeHidden();
      await expect(
        row.getByRole("button", { name: "Administer", exact: true }),
      ).toBeVisible();
      expect((await getOrderViaApi(patientId, senna.id)).status).toBe("active");
    });

    await test.step("Discontinue ends it and hides the row", async () => {
      await (
        await openStatusMenu(
          page,
          row.getByRole("button", { name: "More Actions" }),
        )
      )
        .getByRole("menuitem", { name: "Discontinue" })
        .click();
      await confirm.getByRole("button", { name: "Discontinue" }).click();
      await expectAndDismissToast(page, "Medication status updated");

      await expect(page.getByText(MEDICINES.senna.display)).toHaveCount(0);
      await expect(chartRow(page, MEDICINES.zinc.display)).toBeVisible();
      await expect(
        page.getByText("1 discontinued medication(s) hidden"),
      ).toBeVisible();
      expect((await getOrderViaApi(patientId, senna.id)).status).toBe("ended");
    });

    await test.step("Shown again, it is Stopped, struck through and has no actions", async () => {
      await page
        .getByRole("checkbox", { name: "Show discontinued (1)" })
        .check();
      await expect(row.getByText("Stopped", { exact: true })).toBeVisible();
      await expect(
        row.getByText(MEDICINES.senna.display, { exact: true }),
      ).toHaveCSS("text-decoration-line", "line-through");
      await expect(
        row.getByRole("button", { name: "Administer", exact: true }),
      ).toHaveCount(0);
      await expect(
        row.getByRole("button", { name: "More Actions" }),
      ).toHaveCount(0);
    });

    await test.step("The prescription shows the medicine as Ended", async () => {
      await page
        .getByRole("tab", { name: "Prescriptions", exact: true })
        .click();
      const prescriptions = page.getByRole("tabpanel", {
        name: "Prescriptions",
      });
      await expect(
        prescriptions.getByText(MEDICINES.senna.display),
      ).toBeVisible();
      await expect(
        prescriptions.getByText("Ended", { exact: true }),
      ).toHaveCount(1);
    });
  });

  test("discontinuing one order of a medicine leaves its other order running", async ({
    page,
  }) => {
    const first = await order(MEDICINES.senna, { note: "First course" });
    const second = await order(MEDICINES.senna, {
      note: "Second course",
      hours: 8,
      dayOffset: 0,
    });
    const row = chartRow(page, MEDICINES.senna.display);

    await test.step("Expand the medicine's orders", async () => {
      await openChart(page);
      await row.getByRole("button", { name: "Expand" }).click();
      await expect(
        entryCell(page, "First course").getByText("Active", { exact: true }),
      ).toBeVisible();
    });

    await test.step("Discontinue the first order", async () => {
      const menu = await openStatusMenu(
        page,
        entryActions(page, "First course"),
      );
      await menu.getByRole("menuitem", { name: "Discontinue" }).click();
      const confirm = page.getByRole("alertdialog", {
        name: "Discontinue Medication",
      });
      // One order: the dialog names the medicine, not a count of orders.
      await expect(confirm).toContainText(
        `${MEDICINES.senna.display} will be marked as ended.`,
      );
      await confirm.getByRole("button", { name: "Discontinue" }).click();
      await expectAndDismissToast(page, "Medication status updated");
    });

    await test.step("Only the first order ends; the medicine is still given", async () => {
      await expect(
        entryCell(page, "First course").getByText("Ended", { exact: true }),
      ).toBeVisible();
      await expect(entryActions(page, "First course")).toHaveCount(0);
      await expect(
        entryCell(page, "Second course").getByText("Active", { exact: true }),
      ).toBeVisible();
      // The medicine is still given, from its other order.
      await expect(row.getByText("Active", { exact: true })).toBeVisible();
      await expect(
        row.getByRole("button", { name: "Administer", exact: true }),
      ).toBeVisible();
      expect((await getOrderViaApi(patientId, first.id)).status).toBe("ended");
      expect((await getOrderViaApi(patientId, second.id)).status).toBe(
        "active",
      );
    });
  });

  test("a medicine on hold cannot be given until it is resumed", async ({
    page,
  }) => {
    const senna = await order(MEDICINES.senna);
    const row = chartRow(page, MEDICINES.senna.display);
    const administer = row.getByRole("button", {
      name: "Administer",
      exact: true,
    });
    const administerMedicine = page.getByRole("button", {
      name: "Administer Medicine",
    });

    await test.step("Put on hold: On Hold badge and no Administer", async () => {
      await openChart(page);
      await (
        await openStatusMenu(
          page,
          row.getByRole("button", { name: "More Actions" }),
        )
      )
        .getByRole("menuitem", { name: "Put on hold" })
        .click();
      await expectAndDismissToast(page, "Medication status updated");

      await expect(row.getByText("On Hold", { exact: true })).toBeVisible();
      await expect(administer).toHaveCount(0);
      // A medicine can still be given without a prescription, but the sheet does
      // not offer the order on hold.
      await administerMedicine.click();
      const sheet = page.getByRole("dialog", { name: "Administer Medicines" });
      await expect(
        sheet.getByRole("button", { name: "Add Medication" }),
      ).toBeVisible();
      await expect(sheet.getByText(MEDICINES.senna.display)).toHaveCount(0);
      await sheet.getByRole("button", { name: "Cancel" }).click();
      await expect(sheet).toBeHidden();
      // An order on hold still runs, so the row stays without "Show discontinued".
      await expect(
        page.getByRole("checkbox", { name: "Show discontinued", exact: true }),
      ).toBeVisible();
      expect((await getOrderViaApi(patientId, senna.id)).status).toBe(
        "on_hold",
      );
    });

    await test.step("The Active sub-tab lists it as On Hold", async () => {
      await page.getByRole("tab", { name: "Active", exact: true }).click();
      await expect(
        page
          .getByRole("row")
          .filter({ hasText: MEDICINES.senna.display })
          .getByText("On Hold", { exact: true }),
      ).toBeVisible();
      await page
        .getByRole("tab", { name: "Administration", exact: true })
        .click();
    });

    await test.step("Resume brings Administer back", async () => {
      const menu = await openStatusMenu(
        page,
        row.getByRole("button", { name: "More Actions" }),
      );
      await expect(menu.getByRole("menuitem")).toHaveText([
        "Resume",
        "Mark as Completed",
        "Discontinue",
      ]);
      await menu.getByRole("menuitem", { name: "Resume" }).click();
      await expectAndDismissToast(page, "Medication status updated");

      await expect(row.getByText("Active", { exact: true })).toBeVisible();
      await expect(administer).toBeVisible();
      await expect(administerMedicine).toBeEnabled();
      expect((await getOrderViaApi(patientId, senna.id)).status).toBe("active");
    });
  });

  test("an open Administer dialog cannot save once the order is put on hold elsewhere", async ({
    page,
  }) => {
    const senna = await order(MEDICINES.senna);
    const dialog = page.getByRole("dialog", { name: "Administer Medicine" });

    await test.step("Open Administer for the medicine", async () => {
      await openChart(page);
      await chartRow(page, MEDICINES.senna.display)
        .getByRole("button", { name: "Administer", exact: true })
        .click();
      await expect(
        dialog.getByRole("button", { name: "Administer Medicine" }),
      ).toBeEnabled();
    });

    await test.step("Another clinician puts the order on hold", async () => {
      // Another clinician puts the order on hold while the dialog is open. The
      // chart reloads its orders when the connection comes back (orders are
      // kept for 10 seconds before they are reloaded).
      await setOrderStatusViaApi(patientId, senna.id, "on_hold");
      await page.clock.fastForward("00:15");
      const reloaded = page.waitForResponse(
        (response) =>
          response.url().includes("/medication/request/") &&
          response.url().includes("status=active") &&
          response.ok(),
      );
      await page.context().setOffline(true);
      await page.context().setOffline(false);
      await reloaded;
    });

    await test.step("The dialog no longer records a dose", async () => {
      await expect(dialog.getByRole("alert")).toHaveText(
        "This order was put on hold or stopped, so a dose cannot be recorded for it.",
      );
      await expect(
        dialog.getByRole("button", { name: "Administer Medicine" }),
      ).toBeDisabled();
    });
  });

  test("marking a medicine completed ends it on the chart", async ({
    page,
  }) => {
    const senna = await order(MEDICINES.senna);
    const row = chartRow(page, MEDICINES.senna.display);

    await test.step("Mark the medicine as completed", async () => {
      await openChart(page);
      await (
        await openStatusMenu(
          page,
          row.getByRole("button", { name: "More Actions" }),
        )
      )
        .getByRole("menuitem", { name: "Mark as Completed" })
        .click();
      const confirm = page.getByRole("alertdialog", {
        name: "Mark as Completed",
      });
      await expect(confirm).toContainText(
        `${MEDICINES.senna.display} will be marked as completed. This cannot be undone here.`,
      );
      await confirm.getByRole("button", { name: "Mark as Completed" }).click();
      await expectAndDismissToast(page, "Medication status updated");
    });

    await test.step("The medicine leaves the chart and shows as Stopped", async () => {
      // With no running order left, the chart has nothing to give.
      await expect(page.getByText(MEDICINES.senna.display)).toHaveCount(0);
      await expect(
        page.getByText("No Active Medication Recorded"),
      ).toBeVisible();
      await page
        .getByRole("checkbox", { name: "Show discontinued (1)" })
        .check();
      await expect(row.getByText("Stopped", { exact: true })).toBeVisible();
      expect((await getOrderViaApi(patientId, senna.id)).status).toBe(
        "completed",
      );
    });
  });
});
