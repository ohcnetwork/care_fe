import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import { apiRequest } from "tests/helper/api";
import { createAccount } from "tests/helper/billing";

import {
  createPharmacyPatient,
  dispenseStatusOf,
  dispenseViaApi,
  orderPath,
  orderStatusBadge,
  type PharmacyPatient,
  prescribe,
  seedMedicine,
} from "./pharmacySetup";

test.use({ storageState: "tests/.auth/user.json" });

async function openBill(
  page: Page,
  patient: PharmacyPatient,
  prescriptionId: string,
) {
  await page.goto(
    `${patient.pharmacyPath}/medication_requests/patient/${patient.id}/bill/prescriptions/${prescriptionId}`,
  );
  await expect(
    page.getByRole("heading", { name: "Bill Medications" }),
  ).toBeVisible();
}

/**
 * The info button beside a medicine's Sub. button. It has no name; it is the
 * one with the badge-info icon (a bill of one medicine has only one).
 */
function infoButton(page: Page) {
  return page.locator("button:has(svg.lucide-badge-info)");
}

/** "21/12/2026 02:05 PM", as Dispensed Items shows a time. */
function dispensedOn(date: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  const hours = date.getHours() % 12 || 12;
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(hours)}:${pad(date.getMinutes())} ${date.getHours() < 12 ? "AM" : "PM"}`;
}

test.describe("Dispense history on Bill Medications", () => {
  test("a partly dispensed medicine lists its earlier dispense; a new one has none", async ({
    page,
  }) => {
    const patient = await createPharmacyPatient();
    await createAccount(patient.facilityId, patient.id, {
      name: `E2E Pharmacy account ${faker.string.alphanumeric(8)}`,
    });
    const partlyGiven = await seedMedicine();
    const neverGiven = await seedMedicine();
    // 4 tablets prescribed, 2 already dispensed from the Pharmacy
    const partOrder = await prescribe(patient, partlyGiven, {
      frequency: "QD",
      bounds: { bounds_duration: { value: "4", unit: "d" } },
    });
    const newOrder = await prescribe(patient, neverGiven);
    const earlier = await dispenseViaApi(patient, partlyGiven, {
      quantity: 2,
      requestId: partOrder.id,
      fullyDispensed: false,
    });
    expect(await dispenseStatusOf(patient, partOrder.id)).toBe("partial");
    const { when_prepared } = await apiRequest<{ when_prepared: string }>(
      "GET",
      `/api/v1/medication/dispense/${earlier.id}/`,
    );

    const popover = page.locator('[data-slot="popover-content"]');
    const history = page.getByRole("dialog", { name: "Dispensed Items" });

    await test.step("The info button shows Partially Dispensed and Dispense History", async () => {
      await openBill(page, patient, partOrder.prescriptionId);
      await expect(page.getByText("Partially Dispensed")).toBeVisible();
      await infoButton(page).click();
      await expect(
        popover.getByRole("heading", {
          name: partlyGiven.productKnowledge.name,
        }),
      ).toBeVisible();
      await expect(popover.getByText("Partially Dispensed")).toBeVisible();
      await expect(
        popover.getByText("Not dispensed or substituted yet"),
      ).toHaveCount(0);
    });

    await test.step("Dispense History lists the earlier dispense", async () => {
      await popover.getByRole("button", { name: "Dispense History" }).click();
      await expect(history).toBeVisible();
      await expect(history.getByRole("columnheader")).toHaveText([
        "Item",
        "Quantity",
        "Lot Number",
        "Dispensed On",
        "Status",
        "Total Price",
        "Actions",
      ]);
      const rows = history
        .getByRole("row")
        .filter({ has: page.getByRole("link", { name: "View Order" }) });
      await expect(rows).toHaveCount(1);
      const cells = rows.getByRole("cell");
      await expect(cells.nth(0)).toHaveText(partlyGiven.productKnowledge.name);
      await expect(cells.nth(1)).toHaveText(/^2\b/);
      await expect(cells.nth(2)).toHaveText(partlyGiven.lotNumber);
      await expect(cells.nth(3)).toHaveText(
        dispensedOn(new Date(when_prepared)),
      );
      await expect(cells.nth(4)).toHaveText("Preparation");
      await expect(
        cells.nth(5).locator('[data-slot="monetary-value"]'),
      ).toHaveAttribute("data-amount", "20.00");
    });

    await test.step("View Order opens that order", async () => {
      await history.getByRole("link", { name: "View Order" }).click();
      await expect(page).toHaveURL(
        new RegExp(`${orderPath(patient, earlier.orderId)}(\\?|$)`),
      );
      await expect(orderStatusBadge(page)).toHaveText("Status: Draft");
      await expect(
        page.getByText(partlyGiven.productKnowledge.name, { exact: true }),
      ).toBeVisible();
    });

    await test.step("A medicine never dispensed says so", async () => {
      await openBill(page, patient, newOrder.prescriptionId);
      await expect(page.getByTitle(neverGiven.lotNumber)).toBeVisible();
      await infoButton(page).click();
      await expect(
        popover.getByRole("heading", {
          name: neverGiven.productKnowledge.name,
        }),
      ).toBeVisible();
      await expect(
        popover.getByText("Not dispensed or substituted yet"),
      ).toBeVisible();
      await expect(
        popover.getByRole("button", { name: "Dispense History" }),
      ).toHaveCount(0);
      await expect(popover.getByText("Partially Dispensed")).toHaveCount(0);
    });
  });
});
