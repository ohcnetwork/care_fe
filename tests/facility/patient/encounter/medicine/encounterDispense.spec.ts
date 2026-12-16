import { faker } from "@faker-js/faker";
import {
  type APIRequestContext,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import { apiRequest } from "tests/helper/api";
import {
  createTestEncounter,
  setEncounterStatus,
} from "tests/helper/encounter";
import { type SeededStock, seedStock } from "tests/helper/inventory";
import { createLocation } from "tests/helper/locations";
import { getDispenseOrder, getLotStock } from "tests/helper/pharmacy";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { facilityRootOrganizationId } from "tests/helper/roleUser";
import { getFacilityId } from "tests/support/facilityId";

import { cardDate } from "./prescriptionHelpers";

test.use({ storageState: "tests/.auth/user.json" });

interface Dispensary {
  id: string;
  name: string;
}

/**
 * A store location linked to the facility's root department, where the
 * admin, the nurse and staff are members, so it is one of "their" locations
 * that Dispense offers. (The fixture Pharmacy is linked to no department, so
 * Dispense never offers it.)
 */
async function createDispensary(
  request: APIRequestContext,
  facilityId: string,
): Promise<Dispensary> {
  const location = await createLocation(request, facilityId, {
    name: `E2E Dispensary ${faker.string.alphanumeric(8)}`,
    inventoryUsage: "store",
  });
  await apiRequest(
    "POST",
    `/api/v1/facility/${facilityId}/location/${location.id}/organizations_add/`,
    { organization: await facilityRootOrganizationId(facilityId) },
  );
  return location;
}

/** Tablets of the medicine's lot in stock at its location. */
async function stockOf(medicine: SeededStock): Promise<number> {
  return (
    await getLotStock(medicine.productKnowledge.name, {
      locationId: medicine.locationId,
    })
  ).netContent;
}

/**
 * Dispenses tablets of the medicine in the encounter through the API, as
 * the Dispense drawer does: a Completed dispense in a new dispense order.
 */
async function dispenseViaApi(
  encounterId: string,
  medicine: SeededStock,
  quantity = 1,
): Promise<{ orderId: string }> {
  const lot = await getLotStock(medicine.productKnowledge.name, {
    locationId: medicine.locationId,
  });
  const created = await apiRequest<{ order: { id: string } }>(
    "POST",
    `/api/v1/medication/dispense/`,
    {
      status: "completed",
      category: "outpatient",
      when_prepared: new Date().toISOString(),
      dosage_instruction: [],
      encounter: encounterId,
      location: medicine.locationId,
      authorizing_request: null,
      item: lot.inventoryItemId,
      quantity: String(quantity),
      days_supply: "1",
      fully_dispensed: true,
      create_dispense_order: {
        alternate_identifier: `E2E-${faker.string.alphanumeric(12)}`,
      },
    },
  );
  return { orderId: created.order.id };
}

test.describe("Dispense from an encounter", () => {
  let facilityId: string;
  let patientId: string;
  let encounterId: string;
  let encounterUrl: string;

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    ({ patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId));
    encounterUrl = `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}`;
  });

  /** Opens the Dispense History sub-tab of the encounter's Medications tab. */
  async function openDispenseHistory(page: Page) {
    await page.goto(`${encounterUrl}/medicines`);
    await page.getByRole("tab", { name: "Dispense History" }).click();
    const panel = page.getByRole("tabpanel", { name: "Dispense History" });
    await expect(
      panel.getByPlaceholder("Search", { exact: true }),
    ).toBeVisible();
    return panel;
  }

  /** Picks a location in the "Select Location" dialog, searching for it. */
  async function selectLocation(page: Page, location: Dispensary) {
    const picker = page.getByRole("dialog", { name: "Select Location" });
    await expect(picker).toBeVisible();
    await picker.getByRole("combobox").fill(location.name);
    await picker.getByRole("option", { name: location.name }).click();
    await expect(picker).toBeHidden();
  }

  /** Opens the Dispense drawer at the location from Dispense History. */
  async function openDrawer(page: Page, panel: Locator, location: Dispensary) {
    await panel.getByRole("button", { name: "Dispense", exact: true }).click();
    await selectLocation(page, location);
    const drawer = page.getByRole("dialog", { name: "Dispense" });
    await expect(
      drawer.getByRole("button", {
        name: `Selected Location ${location.name}`,
      }),
    ).toBeVisible();
    return drawer;
  }

  /** Adds a product to the drawer from Add Item. */
  async function addItem(page: Page, drawer: Locator, medicine: SeededStock) {
    await drawer.getByRole("combobox").filter({ hasText: "Add Item" }).click();
    await page
      .getByPlaceholder("Search Product Knowledge")
      .fill(medicine.productKnowledge.name);
    await page
      .getByRole("option", { name: medicine.productKnowledge.name })
      .click();
    return drawer
      .getByRole("row")
      .filter({ hasText: medicine.productKnowledge.name });
  }

  /** The order cards of Dispense History, each with its View Order link. */
  function orderLinks(panel: Locator) {
    return panel.getByRole("link", { name: "View Order" });
  }

  // Expected the history to show the order as Completed; under load it can
  // keep showing Draft. The drawer refreshes the history right after
  // dispensing, before the order is marked completed, and the order
  // update refreshes only ["dispenseOrder"], not the history's
  // ["medication_dispense", ...] (src/components/Consumable/DispenseDrawer.tsx:257,
  // src/components/Medicine/EncounterDispenseHistory.tsx:60).
  test.fixme("dispensing an item completes the order, lists it in the history and lowers the stock", async ({
    page,
    request,
  }) => {
    const dispensary = await createDispensary(request, facilityId);
    const medicine = await seedStock({
      locationId: dispensary.id,
      productType: "medication",
      quantity: 5,
    });
    const panel = await openDispenseHistory(page);

    await test.step("Nothing has been dispensed yet", async () => {
      await expect(
        panel.getByText("No dispense history found", { exact: true }),
      ).toBeVisible();
      await expect(
        panel.getByText("Medicines dispensed for this encounter appear here"),
      ).toBeVisible();
      await expect(panel.getByPlaceholder("Search Medications")).toBeDisabled();
    });

    const drawer = await openDrawer(page, panel, dispensary);

    await test.step("Add Item picks the lot and a quantity of 1", async () => {
      await expect(drawer.getByText("No items added yet")).toBeVisible();
      await expect(
        drawer.getByText(
          "Add items to dispense now. No invoice will be created.",
        ),
      ).toBeVisible();
      const row = await addItem(page, drawer, medicine);
      await expect(
        row
          .getByRole("button", {
            name: new RegExp(`^${medicine.lotNumber} .*5\\.00 tablets$`),
          })
          .first(),
      ).toBeVisible();
      await expect(row.getByRole("spinbutton")).toHaveValue("1");
      await expect(drawer.getByText("Selected 1 item.")).toBeVisible();
    });

    await test.step("Confirm Dispense saves it", async () => {
      await drawer.getByRole("button", { name: /^Confirm Dispense/ }).click();
      await expect(
        page
          .locator("li[data-sonner-toast]")
          .filter({ hasText: "Items dispensed successfully" }),
      ).toBeVisible();
      await expect(drawer).toBeHidden();
    });

    let orderId = "";

    await test.step("The history shows the completed order and its item", async () => {
      await expect(orderLinks(panel)).toHaveCount(1);
      await expect(panel).toContainText(
        `${dispensary.name}Completed${cardDate(new Date())} · `,
      );
      // The order's read-only item list: medicine, lot, quantity and status.
      await expect
        .poll(async () => (await panel.innerText()).replace(/\s+/g, " "))
        .toMatch(
          new RegExp(
            `\\(1 items\\) View Order Medicine Instructions Quantity Status ${medicine.productKnowledge.name} Batch: ${medicine.lotNumber} Exp: \\d{2}/\\d{2}/\\d{4} 1 Completed`,
          ),
        );
      const href = await orderLinks(panel).getAttribute("href");
      orderId = href!.split("/").at(-1)!;
    });

    expect(await stockOf(medicine)).toBe(4);
    expect((await getDispenseOrder(facilityId, orderId)).status).toBe(
      "completed",
    );

    await test.step("View Order opens the order at its location", async () => {
      await orderLinks(panel).click();
      await expect(page).toHaveURL(
        new RegExp(
          `/locations/${dispensary.id}/medication_dispense/order/${orderId}$`,
        ),
      );
      await expect(page.getByText(/^Status: /)).toHaveText("Status: Completed");
    });
  });

  for (const role of ["nurse", "staff"] as const) {
    test.describe(`as ${role}`, () => {
      test.use({ storageState: `tests/.auth/${role}.json` });

      test(`a ${role}'s dispense is saved, but its order stays in Draft`, async ({
        page,
        request,
      }) => {
        const dispensary = await createDispensary(request, facilityId);
        const medicine = await seedStock({
          locationId: dispensary.id,
          productType: "medication",
          quantity: 5,
        });

        const { panel, drawer } =
          await test.step("Dispense the medicine", async () => {
            const panel = await openDispenseHistory(page);
            const drawer = await openDrawer(page, panel, dispensary);
            const row = await addItem(page, drawer, medicine);
            // The quantity shows once the lot is picked.
            await expect(row.getByRole("spinbutton")).toHaveValue("1");
            await drawer
              .getByRole("button", { name: /^Confirm Dispense/ })
              .click();
            return { panel, drawer };
          });

        await test.step("The items are dispensed, but completing the order is refused", async () => {
          // Only a pharmacist may complete the order; the items are dispensed.
          const toasts = page.locator("li[data-sonner-toast]");
          await expect(
            toasts.filter({ hasText: "Items dispensed successfully" }),
          ).toBeVisible();
          await expect(
            toasts.filter({
              hasText: "You do not have permission to update dispense order",
            }),
          ).toBeVisible();
          await expect(drawer).toBeHidden();
        });

        await test.step("The order stays in Draft with a completed dispense", async () => {
          await expect(orderLinks(panel)).toHaveCount(1);
          await expect(panel).toContainText(`${dispensary.name}Draft`);
          // The dispense itself is Completed.
          await expect
            .poll(async () => (await panel.innerText()).replace(/\s+/g, " "))
            .toContain(` ${medicine.productKnowledge.name} Batch: `);
          await expect
            .poll(async () => (await panel.innerText()).replace(/\s+/g, " "))
            .toMatch(/ 1 Completed$/);
          expect(await stockOf(medicine)).toBe(4);
          const orderId = (await orderLinks(panel).getAttribute("href"))!
            .split("/")
            .at(-1)!;
          expect((await getDispenseOrder(facilityId, orderId)).status).toBe(
            "draft",
          );
        });
      });
    });
  }

  test("changing the location asks before it discards the added items", async ({
    page,
    request,
  }) => {
    const dispensary = await createDispensary(request, facilityId);
    const other = await createDispensary(request, facilityId);
    const medicine = await seedStock({
      locationId: dispensary.id,
      productType: "medication",
      quantity: 2,
    });

    const panel = await openDispenseHistory(page);
    const drawer = await openDrawer(page, panel, dispensary);
    const row = await addItem(page, drawer, medicine);
    const locationButton = drawer.getByRole("button", {
      name: /^Selected Location /,
    });
    const warning = page.getByRole("dialog", { name: "Change Location?" });

    await test.step("Stay here keeps the items", async () => {
      await locationButton.click();
      await expect(warning).toContainText(
        `You’ve already added items for ${dispensary.name}, but haven’t marked them as dispensed. Switching to a new location will discard your current list.`,
      );
      await warning.getByRole("button", { name: "Stay here" }).click();
      await expect(warning).toBeHidden();
      await expect(row).toBeVisible();
      await expect(locationButton).toHaveText(
        `Selected Location${dispensary.name}`,
      );
    });

    await test.step("Discard & Switch empties the list at the new location", async () => {
      await locationButton.click();
      await warning.getByRole("button", { name: "Discard & Switch" }).click();
      await selectLocation(page, other);
      await expect(locationButton).toHaveText(`Selected Location${other.name}`);
      await expect(drawer.getByText("No items added yet")).toBeVisible();
      await expect(row).toHaveCount(0);
    });

    expect(await stockOf(medicine)).toBe(2);
  });

  test("an item can't be dispensed beyond its stock or where it has no stock", async ({
    page,
    request,
  }) => {
    const dispensary = await createDispensary(request, facilityId);
    const medicine = await seedStock({
      locationId: dispensary.id,
      productType: "medication",
      quantity: 1,
    });
    // In stock only at the Pharmacy, not here.
    const elsewhere = await seedStock({
      productType: "medication",
      quantity: 1,
    });

    const panel = await openDispenseHistory(page);
    const drawer = await openDrawer(page, panel, dispensary);
    const toasts = page.locator("li[data-sonner-toast]");
    const confirm = drawer.getByRole("button", { name: /^Confirm Dispense/ });

    await test.step("More than the lot holds is refused", async () => {
      const row = await addItem(page, drawer, medicine);
      await row.getByRole("spinbutton").fill("2");
      await confirm.click();
      await expect(
        toasts.filter({
          hasText: `Quantity for ${medicine.productKnowledge.name} (Lot: ${medicine.lotNumber}) selected exceeds available stock. Requested: 2, Available: 1`,
        }),
      ).toBeVisible();
      await expect(drawer).toBeVisible();
      await row.getByRole("spinbutton").fill("1");
    });

    await test.step("An item with no stock here is refused", async () => {
      const row = await addItem(page, drawer, elsewhere);
      await expect(row.getByText("No Stock Available")).toBeVisible();
      await expect(
        row.getByText(
          "Remove this item to dispense other items from the list.",
        ),
      ).toBeVisible();
      await confirm.click();
      await expect(
        toasts.filter({
          hasText: `Selected items: ${elsewhere.productKnowledge.name} are not in stock`,
        }),
      ).toBeVisible();
      await expect(drawer).toBeVisible();
      await expect(orderLinks(panel)).toHaveCount(0);
      expect(await stockOf(medicine)).toBe(1);
    });

    await test.step("Without it, the rest is dispensed", async () => {
      await expect(drawer.getByRole("spinbutton")).toHaveValue("1");
      await drawer
        .getByRole("button", {
          name: `Remove item ${elsewhere.productKnowledge.name}`,
        })
        .click();
      await confirm.click();
      await expect(
        toasts.filter({ hasText: "Items dispensed successfully" }),
      ).toBeVisible();
      await expect(orderLinks(panel)).toHaveCount(1);
      expect(await stockOf(medicine)).toBe(0);
      expect(await stockOf(elsewhere)).toBe(1);
    });
  });

  test("a completed encounter has no Dispense button", async ({ page }) => {
    await setEncounterStatus(encounterId, "completed");

    const panel =
      await test.step("Open the completed encounter's dispense history", async () =>
        openDispenseHistory(page));

    await test.step("The history offers no Dispense", async () => {
      await expect(
        panel.getByText("No dispense history found", { exact: true }),
      ).toBeVisible();
      await expect(
        panel.getByRole("button", { name: "Dispense", exact: true }),
      ).toHaveCount(0);
    });
  });

  test.describe("as a nurse", () => {
    test.use({ storageState: "tests/.auth/nurse.json" });

    test("the history lists only this encounter's orders, five to a page, with search", async ({
      page,
      request,
    }) => {
      const dispensary = await createDispensary(request, facilityId);
      const medicine = await seedStock({
        locationId: dispensary.id,
        productType: "medication",
        quantity: 10,
      });
      const otherMedicine = await seedStock({
        locationId: dispensary.id,
        productType: "medication",
        quantity: 2,
      });
      // Six orders here, and one of another medicine in another encounter
      // of the patient.
      for (let i = 0; i < 6; i++) await dispenseViaApi(encounterId, medicine);
      const otherEncounterId = await createTestEncounter(facilityId, patientId);
      await dispenseViaApi(otherEncounterId, otherMedicine);

      const panel = await openDispenseHistory(page);

      await test.step("Five orders a page", async () => {
        await expect(orderLinks(panel)).toHaveCount(5);
        await expect(panel).toContainText(medicine.productKnowledge.name);
        await expect(panel).not.toContainText(
          otherMedicine.productKnowledge.name,
        );
        await page.getByRole("button", { name: "Go to page 2" }).click();
        await expect(orderLinks(panel)).toHaveCount(1);
      });

      await test.step("Search keeps the orders with a matching medicine", async () => {
        const search = panel.getByPlaceholder("Search", { exact: true });
        await search.fill(medicine.productKnowledge.name);
        await expect(orderLinks(panel)).toHaveCount(5);
        await search.fill(otherMedicine.productKnowledge.name);
        await expect(
          panel.getByText("No matches found", { exact: true }),
        ).toBeVisible();
        await expect(
          panel.getByText(
            `No medications match ${otherMedicine.productKnowledge.name}`,
          ),
        ).toBeVisible();
        await expect(orderLinks(panel)).toHaveCount(0);
      });
    });
  });
});
