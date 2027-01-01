import { faker } from "@faker-js/faker";
import { apiRequest } from "tests/helper/api";
import { createResourceCategory } from "tests/helper/billing";
import {
  createTestEncounter,
  setEncounterStatus,
} from "tests/helper/encounter";
import { type SeededStock, seedStock } from "tests/helper/inventory";
import { createLocation } from "tests/helper/locations";
import { getDispenseOrder, getLotStock } from "tests/helper/pharmacy";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { facilityRootOrganizationId } from "tests/helper/roleUser";
import { receiveBatch } from "tests/helper/supply";
import { getFacilityId } from "tests/support/facilityId";
import {
  type APIRequestContext,
  expect,
  type Locator,
  type Page,
  test,
} from "tests/test";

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

  /** Picks a location from a location list, searching for it. Selecting a
   *  row picks it; there is no separate Select button. */
  async function selectLocation(scope: Page | Locator, location: Dispensary) {
    await scope
      .getByRole("searchbox", { name: "Search locations" })
      .fill(location.name);
    await scope.getByRole("option", { name: location.name }).click();
  }

  /** The drawer's location chip, which opens the location list. */
  function locationChip(drawer: Locator, location: Dispensary) {
    return drawer.getByRole("button", { name: `From: ${location.name}` });
  }

  /** Opens the Dispense drawer from Dispense History and picks the location
   *  in it (the drawer asks first when it has none to offer). */
  async function openDrawer(page: Page, panel: Locator, location: Dispensary) {
    await panel.getByRole("button", { name: "Dispense", exact: true }).click();
    const drawer = page.getByRole("dialog", { name: "Dispense" });
    await selectLocation(drawer, location);
    await expect(locationChip(drawer, location)).toBeVisible();
    return drawer;
  }

  /** Adds a product from the add field, which is the search itself. */
  async function addItem(page: Page, drawer: Locator, medicine: SeededStock) {
    await drawer
      .getByRole("combobox", { name: "Add Item" })
      .fill(medicine.productKnowledge.name);
    await page
      .getByRole("option", { name: medicine.productKnowledge.name })
      .click();
    return drawer
      .getByRole("row")
      .filter({ hasText: medicine.productKnowledge.name });
  }

  function dispenseButton(drawer: Locator) {
    return drawer.getByRole("button", { name: /^Dispense \d+ items?$/ });
  }

  /** The order cards of Dispense History, each with its View Order link. */
  function orderLinks(panel: Locator) {
    return panel.getByRole("link", { name: "View Order" });
  }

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
            // An added item starts at 1, from the lot that expires first.
            await expect(row.getByRole("spinbutton")).toHaveValue("1");
            await dispenseButton(drawer).click();
            return { panel, drawer };
          });

        await test.step("The items are dispensed, but completing the order is refused", async () => {
          // Only a pharmacist may complete the order; the items are dispensed.
          const toasts = page.locator("li[data-sonner-toast]");
          await expect(
            drawer.getByText("Items dispensed successfully"),
          ).toBeVisible();
          await expect(
            toasts.filter({
              hasText: "You do not have permission to update dispense order",
            }),
          ).toBeVisible();
          await drawer.getByRole("button", { name: "Done" }).click();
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
    const locationButton = locationChip(drawer, dispensary);
    const warning = page.getByRole("alertdialog", { name: "Change Location?" });

    await test.step("Stay here keeps the items", async () => {
      await locationButton.click();
      await expect(warning).toContainText(
        `You’ve already added items for ${dispensary.name}, but haven’t marked them as dispensed. Switching to a new location will discard your current list.`,
      );
      await warning.getByRole("button", { name: "Stay here" }).click();
      await expect(warning).toBeHidden();
      await expect(row).toBeVisible();
      await expect(locationButton).toBeVisible();
    });

    await test.step("Discard & Switch empties the list at the new location", async () => {
      await locationButton.click();
      await warning.getByRole("button", { name: "Discard & Switch" }).click();
      await selectLocation(page, other);
      await expect(locationChip(drawer, other)).toBeVisible();
      await expect(
        drawer.getByText("Search for an item to add it."),
      ).toBeVisible();
      await expect(row).toHaveCount(0);
    });

    expect(await stockOf(medicine)).toBe(2);
  });

  test("a location with sub-locations opens on tap, and either it or a sub-location can be used", async ({
    page,
    request,
  }) => {
    const dispensary = await createDispensary(request, facilityId);
    const shelf = await createLocation(request, facilityId, {
      name: `E2E Shelf ${faker.string.alphanumeric(8)}`,
      parent: dispensary.id,
      inventoryUsage: "store",
    });

    const panel = await openDispenseHistory(page);
    await panel.getByRole("button", { name: "Dispense", exact: true }).click();
    const drawer = page.getByRole("dialog", { name: "Dispense" });
    const search = drawer.getByRole("searchbox", { name: "Search locations" });

    await test.step("Tapping the location opens it rather than picking it", async () => {
      await search.fill(dispensary.name);
      const parentRow = drawer.getByRole("option", { name: dispensary.name });
      await expect(parentRow).toContainText("Has sub-locations");
      await parentRow.click();
      // A panel names the opened location; a back button says where it leads.
      const opened = drawer.getByRole("region", { name: dispensary.name });
      await expect(opened).toBeVisible();
      // One compact row: back, the location and where it sits, and Use.
      await expect(opened).toContainText("in My locations");
      expect((await opened.boundingBox())!.height).toBeLessThan(64);
      await expect(drawer.getByText(`Inside ${dispensary.name}`)).toBeVisible();
      await drawer
        .getByRole("button", { name: "Back to My locations" })
        .click();
      await expect(opened).toBeHidden();
      await search.fill(dispensary.name);
      await parentRow.click();
      await expect(opened).toBeVisible();
    });

    await test.step("A sub-location is picked on tap", async () => {
      await drawer.getByRole("option", { name: shelf.name }).click();
      await expect(
        drawer.getByRole("button", {
          name: new RegExp(`^From: (.* › )?${shelf.name}$`),
        }),
      ).toBeVisible();
    });

    await test.step("Select picks the opened location itself", async () => {
      await drawer
        .getByRole("button", {
          name: new RegExp(`^From: (.* › )?${shelf.name}$`),
        })
        .click();
      await page
        .getByRole("searchbox", { name: "Search locations" })
        .fill(dispensary.name);
      await page.getByRole("option", { name: dispensary.name }).click();
      await page
        .getByRole("button", { name: `Select ${dispensary.name}`, exact: true })
        .click();
      await expect(locationChip(drawer, dispensary)).toBeVisible();
      // Focus goes straight on to adding items there.
      await expect(
        drawer.getByRole("combobox", { name: "Add Item" }),
      ).toBeFocused();
    });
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
    const confirm = dispenseButton(drawer);

    await test.step("More than the lot holds is flagged in the row", async () => {
      const row = await addItem(page, drawer, medicine);
      // A single lot is stated, not offered as a choice.
      await expect(
        row.getByRole("combobox", {
          name: `Lot: ${medicine.productKnowledge.name}`,
        }),
      ).toHaveCount(0);
      await expect(row.getByText(medicine.lotNumber)).toBeVisible();
      await expect(row.getByText("1 available")).toBeVisible();
      const quantity = row.getByRole("spinbutton");
      await quantity.fill("2");
      await expect(row.getByText("Only 1 available")).toBeVisible();
      await expect(quantity).toHaveAttribute("aria-invalid", "true");
      await expect(confirm).toBeDisabled();
      await quantity.fill("1");
      await expect(confirm).toBeEnabled();
    });

    await test.step("An item with no stock here can't be added", async () => {
      await drawer
        .getByRole("combobox", { name: "Add Item" })
        .fill(elsewhere.productKnowledge.name);
      const option = page.getByRole("option", {
        name: elsewhere.productKnowledge.name,
      });
      await expect(option).toContainText("Out of stock here");
      await expect(option).toHaveAttribute("aria-disabled", "true");
      // Escape closes the list, not the drawer.
      await page.keyboard.press("Escape");
      await expect(option).toBeHidden();
      await expect(page.getByRole("alertdialog")).toHaveCount(0);
      await expect(
        drawer.getByRole("row").filter({
          hasText: elsewhere.productKnowledge.name,
        }),
      ).toHaveCount(0);
    });

    await test.step("The rest is dispensed", async () => {
      await confirm.click();
      await expect(
        drawer.getByText("Items dispensed successfully"),
      ).toBeVisible();
      await drawer.getByRole("button", { name: "Done" }).click();
      await expect(drawer).toBeHidden();
      await expect(orderLinks(panel)).toHaveCount(1);
      expect(await stockOf(medicine)).toBe(0);
      expect(await stockOf(elsewhere)).toBe(1);
    });
  });

  test("after a dispense, View Order and Create Invoice open their pages", async ({
    page,
    request,
  }) => {
    const dispensary = await createDispensary(request, facilityId);
    const medicine = await seedStock({
      locationId: dispensary.id,
      productType: "medication",
      quantity: 5,
    });

    async function dispenseOne({ remembered }: { remembered: boolean }) {
      const panel = await openDispenseHistory(page);
      let drawer: Locator;
      if (remembered) {
        // The drawer reopens at the location last dispensed from.
        await panel
          .getByRole("button", { name: "Dispense", exact: true })
          .click();
        drawer = page.getByRole("dialog", { name: "Dispense" });
        await expect(locationChip(drawer, dispensary)).toBeVisible();
      } else {
        drawer = await openDrawer(page, panel, dispensary);
      }
      await addItem(page, drawer, medicine);
      await dispenseButton(drawer).click();
      await expect(
        drawer.getByText("Items dispensed successfully"),
      ).toBeVisible();
      return drawer;
    }

    await test.step("View Order opens the dispense order", async () => {
      const drawer = await dispenseOne({ remembered: false });
      await drawer.getByRole("link", { name: "View Order" }).click();
      await expect(page).toHaveURL(
        new RegExp(
          `/locations/${dispensary.id}/medication_dispense/order/[^/?]+$`,
        ),
      );
      await expect(
        page.getByText(medicine.productKnowledge.name).first(),
      ).toBeVisible();
      await expect(page.getByRole("dialog", { name: "Dispense" })).toHaveCount(
        0,
      );
    });

    await test.step("Create Invoice issues an invoice and opens it", async () => {
      const drawer = await dispenseOne({ remembered: true });
      await drawer.getByRole("button", { name: "Create Invoice" }).click();
      await expect(page).toHaveURL(/\/billing\/invoices\/[^/?]+\?sourceUrl=/);
      await expect(
        page
          .locator("li[data-sonner-toast]")
          .filter({ hasText: "Invoice issued successfully" }),
      ).toBeVisible();
      await expect(
        page.getByText(medicine.productKnowledge.name).first(),
      ).toBeVisible();
    });

    expect(await stockOf(medicine)).toBe(3);
  });

  test("a category lists its items without typing, and clearing it goes back to the search", async ({
    page,
    request,
  }) => {
    const dispensary = await createDispensary(request, facilityId);
    const category = await createResourceCategory(facilityId, {
      title: `E2E Category ${faker.string.alphanumeric(8)}`,
      resourceType: "product_knowledge",
    });
    const inCategory = await seedStock({
      locationId: dispensary.id,
      productType: "medication",
      quantity: 2,
      category: category.slug,
    });

    const panel = await openDispenseHistory(page);
    const drawer = await openDrawer(page, panel, dispensary);
    await drawer.getByRole("combobox", { name: "Add Item" }).click();
    // The field-end button opens the categories, listed as options.
    const pickCategory = async () => {
      await drawer
        .getByRole("button", { name: "Filter by category", exact: true })
        .click();
      await page
        .getByRole("option", { name: category.title, exact: true })
        .click();
    };

    await pickCategory();
    const option = page.getByRole("option", {
      name: inCategory.productKnowledge.name,
    });
    await expect(option).toContainText("2 available");

    await drawer.getByRole("button", { name: "Clear all filters" }).click();
    // The category's results go; the item may still be in Recently Used,
    // which other tests share in this facility.
    await expect(page.getByRole("listbox")).not.toContainText(category.title);

    await pickCategory();
    await option.click();
    await expect(
      drawer
        .getByRole("row")
        .filter({ hasText: inCategory.productKnowledge.name }),
    ).toBeVisible();
    await expect(
      drawer.getByRole("combobox", { name: "Add Item" }),
    ).toBeFocused();
  });

  test.describe("on a phone", () => {
    test.use({ viewport: { width: 375, height: 812 } });

    test("items are added from the search and counted with the stepper, with no keyboard", async ({
      page,
      request,
    }) => {
      const dispensary = await createDispensary(request, facilityId);
      const medicine = await seedStock({
        locationId: dispensary.id,
        productType: "medication",
        quantity: 5,
      });
      const second = await seedStock({
        locationId: dispensary.id,
        productType: "medication",
        quantity: 4,
      });

      const panel = await openDispenseHistory(page);
      const drawer = await openDrawer(page, panel, dispensary);
      const card = drawer
        .getByRole("listitem")
        .filter({ hasText: medicine.productKnowledge.name });
      const typing = () =>
        page.evaluate(() =>
          ["INPUT", "TEXTAREA"].includes(document.activeElement?.tagName ?? ""),
        );

      await test.step("With nothing added, the search is already on screen", async () => {
        const search = drawer.getByPlaceholder("Search items");
        await expect(search).toBeVisible();
        // It waits for a tap: no keyboard opens by itself.
        expect(await typing()).toBe(false);
        await search.fill(medicine.productKnowledge.name);
        const option = drawer.getByRole("option", {
          name: medicine.productKnowledge.name,
        });
        await expect(option).toContainText("5 available");
        await option.click();
        await expect(card).toBeVisible();
        expect(await typing()).toBe(false);
      });

      await test.step("Later items come from the add bar's search drawer", async () => {
        await drawer.getByRole("combobox", { name: "Add Item" }).click();
        const search = page.getByRole("dialog", { name: "Add Item" });
        await search
          .getByPlaceholder("Search items")
          .fill(second.productKnowledge.name);
        await search
          .getByRole("option", { name: second.productKnowledge.name })
          .click();
        await expect(search).toBeHidden();
        await expect(
          drawer
            .getByRole("listitem")
            .filter({ hasText: second.productKnowledge.name }),
        ).toBeVisible();
        expect(await typing()).toBe(false);
        await drawer
          .getByRole("listitem")
          .filter({ hasText: second.productKnowledge.name })
          .getByRole("button", { name: /^Remove/ })
          .click();
      });

      await test.step("The stepper steps the count, and its field takes a typed count", async () => {
        await card.getByRole("button", { name: "Increase quantity" }).click();
        const input = card.getByRole("spinbutton", { name: "Quantity" });
        await expect(input).toHaveValue("2");
        await input.fill("6");
        await expect(card.getByText("Only 5 available")).toBeVisible();
        await input.fill("3");
        await expect(card.getByText("Only 5 available")).toBeHidden();
        await card.getByRole("button", { name: "Decrease quantity" }).click();
        await card.getByRole("button", { name: "Increase quantity" }).click();
        await expect(input).toHaveValue("3");
      });

      await test.step("Dispense", async () => {
        // A receipt line: the count and the total sit at the button's ends.
        const button = (await dispenseButton(drawer).boundingBox())!;
        const count = (await drawer
          .getByText("1 item", { exact: true })
          .boundingBox())!;
        const total = (await drawer.getByText(/^₹/).last().boundingBox())!;
        expect(Math.abs(count.x - button.x)).toBeLessThan(2);
        expect(
          Math.abs(total.x + total.width - (button.x + button.width)),
        ).toBeLessThan(2);
        await dispenseButton(drawer).click();
        await expect(
          drawer.getByText("Items dispensed successfully"),
        ).toBeVisible();
        await drawer.getByRole("button", { name: "Done" }).click();
        await expect(drawer).toBeHidden();
        expect(await stockOf(medicine)).toBe(2);
      });
    });

    test("the category filter shares the search line", async ({
      page,
      request,
    }) => {
      const dispensary = await createDispensary(request, facilityId);
      const category = await createResourceCategory(facilityId, {
        title: `E2E Category ${faker.string.alphanumeric(8)}`,
        resourceType: "product_knowledge",
      });
      const inCategory = await seedStock({
        locationId: dispensary.id,
        productType: "medication",
        quantity: 2,
        category: category.slug,
      });

      const panel = await openDispenseHistory(page);
      const drawer = await openDrawer(page, panel, dispensary);
      const search = drawer.getByRole("combobox", { name: "Add Item" });
      const filter = drawer.getByRole("button", { name: "Filter by category" });
      await expect(search).toBeVisible();
      // Full height: 1rem of the page shows above it, not the default 6rem.
      await expect
        .poll(async () => Math.round((await drawer.boundingBox())?.y ?? -1))
        .toBe(16);
      await expect(
        drawer.getByRole("group", { name: "Filter by category" }),
      ).toHaveCount(0);
      // One line: the filter sits inside the field's end, not under it.
      const [field, button] = await Promise.all([
        search.boundingBox(),
        filter.boundingBox(),
      ]);
      expect(
        Math.abs(
          field!.y + field!.height / 2 - (button!.y + button!.height / 2),
        ),
      ).toBeLessThan(4);

      // The filter opens a drawer of categories; a pick closes it.
      await filter.click();
      const categories = page.getByRole("dialog", {
        name: "Filter by category",
      });
      await categories.getByRole("button", { name: category.title }).click();
      await expect(categories).toBeHidden();
      await expect(
        drawer.getByRole("button", {
          name: `Filter by category: ${category.title}`,
        }),
      ).toBeVisible();
      await expect(search).toHaveAttribute(
        "placeholder",
        `Search in ${category.title}`,
      );
      const option = drawer.getByRole("option", {
        name: inCategory.productKnowledge.name,
      });
      await expect(option).toContainText("2 available");

      // The location shares the title's row instead of taking a row of its
      // own, and nothing moves or hides while typing.
      const title = drawer.getByRole("heading", { name: "Dispense" });
      const location = drawer.getByRole("button", { name: /^From: / });
      const [titleBox, locationBox] = await Promise.all([
        title.boundingBox(),
        location.boundingBox(),
      ]);
      expect(
        Math.abs(
          titleBox!.y +
            titleBox!.height / 2 -
            (locationBox!.y + locationBox!.height / 2),
        ),
      ).toBeLessThan(4);
      const results = drawer.getByRole("listbox");
      await search.evaluate((input: HTMLElement) => input.blur());
      const restingTop = (await results.boundingBox())!.y;
      await search.focus();
      await search.pressSequentially("a");
      await expect(location).toBeInViewport();
      await expect(
        drawer.getByRole("button", { name: "Clear filters" }),
      ).toBeVisible();
      expect((await results.boundingBox())!.y).toBe(restingTop);
      await search.clear();

      await drawer.getByRole("button", { name: "Clear filters" }).click();
      await expect(drawer.getByRole("listbox")).not.toContainText(
        category.title,
      );
      await expect(filter).toBeVisible();
      await expect(search).toHaveAttribute("placeholder", "Search items");
    });

    test("a long lot number wraps in its card instead of widening the drawer", async ({
      page,
      request,
    }) => {
      const dispensary = await createDispensary(request, facilityId);
      const lotNumber = `LOT${faker.string.alphanumeric(60).toUpperCase()}`;
      const medicine = await seedStock({
        locationId: dispensary.id,
        productType: "medication",
        quantity: 3,
        lotNumber,
      });

      const panel = await openDispenseHistory(page);
      const drawer = await openDrawer(page, panel, dispensary);
      await drawer
        .getByPlaceholder("Search items")
        .fill(medicine.productKnowledge.name);
      await drawer
        .getByRole("option", { name: medicine.productKnowledge.name })
        .click();
      const card = drawer
        .getByRole("listitem")
        .filter({ hasText: medicine.productKnowledge.name });
      await expect(card).toContainText(lotNumber);
      // Its only lot: stated in a read-only field, with no picker to open.
      await expect(card).toContainText("Only lot");
      await expect(
        card.getByRole("button", {
          name: `Lot: ${medicine.productKnowledge.name}`,
        }),
      ).toHaveCount(0);

      // Nothing scrolls sideways: the card and its list fit the screen.
      const [cardBox, drawerBox] = await Promise.all([
        card.boundingBox(),
        drawer.boundingBox(),
      ]);
      expect(cardBox!.x + cardBox!.width).toBeLessThanOrEqual(
        drawerBox!.x + drawerBox!.width,
      );
      const scroller = card.locator(
        "xpath=ancestor::div[contains(@class, 'overflow-y-auto')][1]",
      );
      expect(
        await scroller.evaluate((el) => el.scrollWidth - el.clientWidth),
      ).toBe(0);
    });

    test("a long item name wraps in the search results instead of running under the star", async ({
      page,
      request,
    }) => {
      const dispensary = await createDispensary(request, facilityId);
      const name = `E2E${faker.string.alphanumeric(70)}`;
      await seedStock({
        locationId: dispensary.id,
        productType: "medication",
        quantity: 2,
        name,
      });

      const panel = await openDispenseHistory(page);
      const drawer = await openDrawer(page, panel, dispensary);
      await drawer.getByPlaceholder("Search items").fill(name.slice(0, 20));
      const option = drawer.getByRole("option", { name });
      await expect(option).toBeVisible();

      const nameText = option.getByText(name, { exact: true });
      const star = option
        .locator("xpath=..")
        .getByRole("button", { name: "Add to favorites" });
      const [nameBox, starBox] = await Promise.all([
        nameText.boundingBox(),
        star.boundingBox(),
      ]);
      expect(nameBox!.x + nameBox!.width).toBeLessThanOrEqual(starBox!.x);
      const listbox = drawer.getByRole("listbox");
      expect(
        await listbox.evaluate((el) => el.scrollWidth - el.clientWidth),
      ).toBe(0);
    });

    test("an item with several lots has a lot field that opens the lot picker", async ({
      page,
      request,
    }) => {
      const dispensary = await createDispensary(request, facilityId);
      const medicine = await seedStock({
        locationId: dispensary.id,
        productType: "medication",
        quantity: 3,
      });
      const laterLot = `LATE-${faker.string.alphanumeric(8).toUpperCase()}`;
      await receiveBatch({
        productKnowledge: medicine.productKnowledge,
        locationId: dispensary.id,
        quantity: 4,
        lotNumber: laterLot,
        expirationDate: new Date(
          Date.now() + 3 * 365 * 24 * 60 * 60 * 1000,
        ).toISOString(),
      });

      const panel = await openDispenseHistory(page);
      const drawer = await openDrawer(page, panel, dispensary);
      await drawer
        .getByPlaceholder("Search items")
        .fill(medicine.productKnowledge.name);
      await drawer
        .getByRole("option", { name: medicine.productKnowledge.name })
        .click();

      // A bordered field with a visible label, so it reads as a control.
      const lotField = drawer.getByRole("button", {
        name: `Lot: ${medicine.productKnowledge.name}`,
      });
      await expect(lotField).toBeVisible();
      await expect(lotField).toContainText("Lot");
      await expect(lotField).not.toContainText("Only lot");
      expect(
        await lotField.evaluate((el) => getComputedStyle(el).borderTopWidth),
      ).toBe("1px");

      await lotField.click();
      const picker = page
        .getByRole("dialog")
        .filter({ has: page.getByRole("heading", { name: "Lot" }) });
      await picker.getByRole("button", { name: laterLot }).click();
      await expect(picker).toBeHidden();
      await expect(lotField).toContainText(laterLot);
      await expect(lotField).not.toContainText("Auto");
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
