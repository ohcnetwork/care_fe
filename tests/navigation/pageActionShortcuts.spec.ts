import { expect, test, type Locator, type Page } from "@playwright/test";

import { getDispenseOrder, getPharmacyLocation } from "tests/helper/pharmacy";
import {
  addPurchaseDeliveryItem,
  createDeliveryOrder,
  createProduct,
  createProductKnowledge,
  deliveryOrderStatus,
  purchaseDeliveryUrl,
} from "tests/helper/supply";

import {
  createPharmacyPatient,
  dispenseViaApi,
  orderPath,
  seedMedicine,
} from "tests/facility/services/pharmacy/pharmacySetup";

/**
 * The single-key shortcuts that a button's badge shows, on a pharmacy
 * dispense order and on a purchase delivery order: the key runs the button,
 * Ctrl+K lists the same action, and the key is plain text in a field.
 * Shortcuts are listed in `src/config/keyboardShortcuts.json`.
 */

test.use({ storageState: "tests/.auth/user.json" });

/** The shortcut badge of a button (`ShortcutBadge` with this action id). */
const badge = (scope: Locator | Page, actionId: string) =>
  scope.locator(`[data-shortcut-id="${actionId}"]`);

/** A button with this name and the shortcut badge of the action. */
const shortcutButton = (page: Page, name: RegExp, actionId: string) =>
  page
    .getByRole("button", { name })
    .or(page.getByRole("link", { name }))
    .filter({ has: badge(page, actionId) });

// A shortcut repeated within 300ms of its last press is dropped
// (`shortcutActionHandler`), so wait that long on the page's clock.
async function waitOutShortcutDebounce(page: Page) {
  const pressedAt = await page.evaluate(() => Date.now());
  await expect
    .poll(() => page.evaluate(() => Date.now()), { intervals: [50] })
    .toBeGreaterThanOrEqual(pressedAt + 300);
}

/** Moves focus off any field, so a key press goes to the page. */
async function leaveFields(page: Page) {
  await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
}

/** Opens Ctrl+K; returns the action option with this label and its key. */
async function paletteAction(page: Page, label: string, key: string) {
  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: "Search", exact: true });
  await expect(
    page.getByRole("combobox", { name: "Search patients and page actions" }),
  ).toBeFocused();
  const option = palette.getByRole("option", {
    name: new RegExp(`^${label}\\s*${key}$`),
  });
  return { palette, option };
}

test.describe("Shortcut keys of page buttons", () => {
  test("on a dispense order, H opens Put on hold, the dialog's keys run its buttons, Ctrl+K lists it, and H is text in the search field", async ({
    page,
  }) => {
    const patient = await createPharmacyPatient();
    const medicine = await seedMedicine();
    const dispense = await dispenseViaApi(patient, medicine);
    const holdDialog = page.getByRole("alertdialog", {
      name: "Put this dispense on hold?",
    });
    const putOnHold = shortcutButton(
      page,
      /^Put on hold/,
      "put-on-hold-action",
    );

    await page.goto(orderPath(patient, dispense.orderId));
    await expect(
      page.getByRole("heading", { name: "Dispense Medicines" }),
    ).toBeVisible();
    await expect(putOnHold).toBeEnabled();
    await expect(badge(putOnHold, "put-on-hold-action")).toHaveText("H");

    await test.step("Ctrl+K lists Put on Hold with its key", async () => {
      const { palette, option } = await paletteAction(page, "Put on Hold", "H");
      await expect(option).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(palette).toBeHidden();
    });

    await test.step("H typed in the search field stays text", async () => {
      const search = page.getByPlaceholder("Search", { exact: true });
      await search.click();
      await page.keyboard.press("h");
      await expect(search).toHaveValue("h");
      await expect(holdDialog).toBeHidden();
      await search.fill("");
      await leaveFields(page);
    });

    await test.step("H opens Put on hold, and Esc on Stay on this page closes it", async () => {
      await waitOutShortcutDebounce(page);
      await page.keyboard.press("h");
      await expect(holdDialog).toBeVisible();
      await expect(
        badge(
          holdDialog.getByRole("button", { name: /^Stay on this page/ }),
          "cancel-action",
        ),
      ).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(holdDialog).toBeHidden();
      expect(
        (await getDispenseOrder(patient.facilityId, dispense.orderId)).status,
      ).toBe("draft");
    });

    await test.step("H, then Shift+Enter on the dialog's Put on hold, holds the order", async () => {
      await waitOutShortcutDebounce(page);
      await page.keyboard.press("h");
      await expect(holdDialog).toBeVisible();
      await expect(
        badge(
          holdDialog.getByRole("button", { name: /^Put on hold/ }),
          "submit-action",
        ),
      ).toContainText("⇧");
      await page.keyboard.press("Shift+Enter");
      await expect(
        page.getByRole("heading", { name: "Prescription Queue" }),
      ).toBeVisible();
      await expect(page).toHaveURL(
        new RegExp(`/locations/${patient.pharmacy.id}/medication_requests`),
      );
    });
  });

  test("on a purchase delivery order, E, P and M run Edit Order, Print and Mark as Approved, and Ctrl+K lists them", async ({
    page,
  }) => {
    const pharmacy = await getPharmacyLocation();
    const productKnowledge = await createProductKnowledge();
    const productId = await createProduct({ productKnowledge, price: null });
    const order = await createDeliveryOrder({ destination: pharmacy.id });
    await addPurchaseDeliveryItem(order.id, { productId, quantity: 5 });
    const orderUrl = purchaseDeliveryUrl(pharmacy.id, order.id);
    const heading = page.getByRole("heading", {
      name: order.name,
      exact: true,
    });

    const openOrder = async () => {
      await page.goto(orderUrl);
      await expect(heading).toBeVisible();
      await leaveFields(page);
    };

    await openOrder();
    const actions = [
      { actionId: "edit-order", name: /^Edit Order/, key: "E" },
      { actionId: "print-delivery-order", name: /^Print/, key: "P" },
      { actionId: "mark-as", name: /^Mark as Approved/, key: "M" },
    ];
    for (const { actionId, name, key } of actions) {
      const button = shortcutButton(page, name, actionId);
      await expect(button).toBeEnabled();
      await expect(badge(button, actionId)).toHaveText(key);
    }

    await test.step("Ctrl+K lists the same actions with their keys", async () => {
      const labels = [
        ["Edit Order", "E"],
        ["Print Delivery Order", "P"],
        ["Mark as Approved/Completed", "M"],
      ];
      const { palette } = await paletteAction(page, labels[0][0], labels[0][1]);
      for (const [label, key] of labels) {
        await expect(
          palette.getByRole("option", {
            name: new RegExp(`^${label.replace("/", "\\/")}\\s*${key}$`),
          }),
        ).toBeVisible();
      }
      await page.keyboard.press("Escape");
      await expect(palette).toBeHidden();
    });

    await test.step("E opens Edit Order", async () => {
      await leaveFields(page);
      await page.keyboard.press("e");
      await expect(page).toHaveURL(new RegExp(`${order.id}/edit$`));
    });

    await test.step("P opens the print page", async () => {
      await openOrder();
      // The key only runs once its button is ready (enabled with its badge).
      await expect(
        shortcutButton(page, /^Print/, "print-delivery-order"),
      ).toBeEnabled();
      await page.keyboard.press("p");
      await expect(page).toHaveURL(new RegExp(`${order.id}/print$`));
    });

    await test.step("M marks the order as approved", async () => {
      await openOrder();
      await expect(
        shortcutButton(page, /^Mark as Approved/, "mark-as"),
      ).toBeEnabled();
      await page.keyboard.press("m");
      await expect.poll(() => deliveryOrderStatus(order.id)).toBe("pending");
      await expect(
        shortcutButton(page, /^Mark as Approved/, "mark-as"),
      ).toHaveCount(0);
    });
  });
});
