import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import { apiList, apiRequest } from "tests/helper/api";
import { createOrganization } from "tests/helper/governanceApi";
import { createPurchaseOrder, createSupplier } from "tests/helper/inventory";
import { getPharmacyLocation } from "tests/helper/pharmacy";
import {
  chooseAutocompleteOption,
  createProductKnowledge,
  detailValue,
  locationPath,
  orderRow,
  pickProductKnowledge,
  purchaseOrderUrl,
  requestOrderStatus,
  type SupplyLocation,
  waitForOrderList,
} from "tests/helper/supply";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

const facilityId = getFacilityId();

let pharmacy: SupplyLocation;

test.beforeAll(async () => {
  pharmacy = await getPharmacyLocation(facilityId);
});

const TABS = {
  Requested: "draft,pending",
  Completed: "completed,abandoned,entered_in_error",
};

function purchaseOrdersPath() {
  return `${locationPath(pharmacy.id)}/inventory/external/orders/outgoing`;
}

/**
 * Opens the store's Purchase Orders on `tab` and waits for its list, so a
 * missing row means the order is not listed there.
 */
async function openPurchaseOrders(page: Page, tab: keyof typeof TABS) {
  const requested = waitForOrderList(page, "request", {
    destination: pharmacy.id,
    status: TABS.Requested,
  });
  await page.goto(purchaseOrdersPath());
  await expect(
    page.getByRole("heading", { name: "Purchase Orders" }),
  ).toBeVisible();
  await requested;
  if (tab !== "Requested") {
    const list = waitForOrderList(page, "request", {
      destination: pharmacy.id,
      status: TABS[tab],
    });
    await page.getByRole("tab", { name: tab, exact: true }).click();
    await list;
  }
  await expect(
    page.getByRole("tab", { name: tab, exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  // The loading skeleton is a table too, but without column names.
  await expect(
    page
      .getByRole("columnheader", { name: "Status", exact: true })
      .or(page.getByText("No orders found", { exact: true })),
  ).toBeVisible();
}

/** The status menu (⋮) in the order's header; it has no accessible name. */
function statusMenu(page: Page) {
  return page.locator(
    '[data-slot="dropdown-menu-trigger"]:has(.care-l-ellipsis-v)',
  );
}

async function chooseStatus(page: Page, action: string) {
  await statusMenu(page).click();
  await page.getByRole("menuitem", { name: action, exact: true }).click();
}

/** The saved items (Item, Quantity, Status) of an order page. */
function savedItemRows(page: Page) {
  return page
    .getByRole("table")
    .filter({
      has: page.getByRole("columnheader", { name: "Status", exact: true }),
    })
    .locator("tbody tr");
}

/** The unsaved item rows (Item, Quantity, Actions) of a Draft order. */
function unsavedItemRows(page: Page) {
  return page
    .getByRole("table")
    .filter({
      has: page.getByRole("columnheader", { name: "Actions", exact: true }),
    })
    .locator("tbody tr");
}

function approveButton(page: Page) {
  return page.getByRole("button", { name: /^Mark as Approved/ });
}

function createDeliveryLink(page: Page) {
  return page.getByRole("link", { name: /^Create Delivery Order/ });
}

/** The requested items of an order, as admin. */
function listItems(orderId: string) {
  return apiList<{ status: string; quantity: string; item: { name: string } }>(
    `/api/v1/supply_request/?order=${orderId}&limit=20`,
  );
}

test.describe("Purchase orders", () => {
  test("creates a Draft purchase order for the store with the chosen supplier", async ({
    page,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const supplier = await createSupplier(`E2E Vendor ${stamp}`);
    const team = await createOrganization({
      org_type: "team",
      name: `E2E Vendor team ${stamp}`,
    });
    const name = `E2E Purchase ${stamp}`;
    const note = `Monthly restock ${stamp}`;
    const nameField = page.getByRole("textbox", { name: "Name", exact: true });
    const createButton = page.getByRole("button", { name: /^Create\b/ });

    await test.step("Create Order opens a Draft form with the defaults", async () => {
      await openPurchaseOrders(page, "Requested");
      await page.getByRole("link", { name: /^Create Order/ }).click();
      await expect(page).toHaveURL(`${purchaseOrdersPath()}/new`);
      const heading = page.getByRole("heading", { name: /^Create Order/ });
      await expect(heading).toContainText("Draft");
      await expect(nameField).toBeFocused();
      await expect(
        page.getByText("Vendor/Distributor", { exact: true }),
      ).toBeVisible();
      await expect(page.getByText("Order Tags", { exact: true })).toBeVisible();
      await expect(page.getByRole("combobox", { name: "Intent" })).toHaveText(
        "Order",
      );
      for (const checked of ["Ward Stock", "Non Stock", "Routine"]) {
        await expect(
          page.getByRole("radio", { name: checked, exact: true }),
        ).toBeChecked();
      }
      for (const unchecked of ["Patient Care", "Central", "Urgent"]) {
        await expect(
          page.getByRole("radio", { name: unchecked, exact: true }),
        ).not.toBeChecked();
      }
    });

    await test.step("Cancel returns to the list", async () => {
      await page.getByRole("button", { name: /^Cancel/ }).click();
      await expect(page).toHaveURL(purchaseOrdersPath());
      await page.getByRole("link", { name: /^Create Order/ }).click();
      await expect(nameField).toBeFocused();
    });

    await test.step("A supplier is required", async () => {
      await nameField.fill(name);
      await createButton.click();
      // The message itself is checked in the fixme test below.
      await expect(
        page.getByRole("combobox", { name: "Vendor/Distributor" }),
      ).toHaveAttribute("aria-invalid", "true");
      await expect(page).toHaveURL(`${purchaseOrdersPath()}/new`);
      await openPurchaseOrders(page, "Requested");
      await expect(orderRow(page, name)).toHaveCount(0);
      await page.getByRole("link", { name: /^Create Order/ }).click();
      await nameField.fill(name);
    });

    await test.step("The vendor list offers only suppliers", async () => {
      await page
        .getByRole("combobox")
        .filter({ hasText: "Select Vendor/Distributor" })
        .click();
      const search = page.getByRole("combobox", { name: "Search vendor" });
      await search.fill(team.name);
      await expect(
        page.getByText("No vendor found", { exact: true }),
      ).toBeVisible();
      // Both organizations have the stamp in their names.
      await search.fill(stamp);
      await expect(page.getByRole("option")).toHaveText([supplier.name]);
      await page
        .getByRole("option", { name: supplier.name, exact: true })
        .click();
      await expect(
        page.getByRole("combobox").filter({ hasText: supplier.name }),
      ).toBeVisible();
    });

    await test.step("Create saves a Draft order for the store", async () => {
      await page.getByRole("textbox", { name: /^Note/ }).fill(note);
      await createButton.click();
      await expectToast(page, "Order created successfully");
      await expect(page).toHaveURL(
        new RegExp(`${purchaseOrdersPath()}/[0-9a-f-]{36}$`),
      );
      await expect(
        page.getByRole("heading", { name, exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText(
          `This request is to dispatch items from ${supplier.name} to Pharmacy.`,
        ),
      ).toBeVisible();
      await expect(detailValue(page, "Deliver To")).toHaveText("Pharmacy");
      await expect(detailValue(page, "Supplier")).toHaveText(supplier.name);
      await expect(detailValue(page, "Priority")).toHaveText("Routine");
      await expect(detailValue(page, "Status")).toHaveText("Draft");
      await expect(detailValue(page, "Note")).toHaveText(note);
      await expect(detailValue(page, "Created By")).toContainText("Admin User");
      await expect(detailValue(page, "Category")).toHaveText("Non Stock");
      await expect(detailValue(page, "Intent")).toHaveText("Order");
      await expect(detailValue(page, "Reason")).toHaveText("Ward Stock");
    });

    await test.step("The new order has no items yet", async () => {
      await expect(
        page.getByRole("heading", { name: "Requested Items" }),
      ).toBeVisible();
      await expect(
        page.getByText("No supply requests found", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText("Add items to get started", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("combobox").filter({ hasText: "Add from Item List" }),
      ).toBeVisible();
      await expect(createDeliveryLink(page)).toHaveCount(0);
    });

    await test.step("Purchase Orders lists it under Requested", async () => {
      await openPurchaseOrders(page, "Requested");
      const row = orderRow(page, name);
      await expect(row).toContainText(supplier.name);
      await expect(row).toContainText("Pharmacy");
      await expect(row).toContainText("Draft");
      await expect(row).toContainText("Routine");
    });
  });

  // Expected: Create without a supplier shows "Supplier is required" (doc
  // create-purchase-order, en.json `supplier_required`). Actual: the form
  // starts with supplier undefined (RequestOrderForm.tsx:186), so the schema's
  // message for "" (line 78) never applies and the global zod error map
  // (src/lib/zod.ts:8) shows "Required" instead.
  test.fixme("Create without a supplier shows Supplier is required", async ({
    page,
  }) => {
    await page.goto(`${purchaseOrdersPath()}/new`);
    await page
      .getByRole("textbox", { name: "Name", exact: true })
      .fill(`E2E No supplier ${faker.string.alphanumeric(8)}`);
    await page.getByRole("button", { name: /^Create\b/ }).click();
    await expect(
      page.getByText("Supplier is required", { exact: true }),
    ).toBeVisible();
  });

  test("adds requested items and approves the order", async ({ page }) => {
    const [first, second] = await Promise.all([
      createProductKnowledge(),
      createProductKnowledge(),
    ]);
    const order = await createPurchaseOrder();
    const addFromItemList = page
      .getByRole("combobox")
      .filter({ hasText: "Add from Item List" });
    const addItem = page.getByRole("combobox").filter({ hasText: "Add Item" });
    const review = page.getByText("Review and finalise this request order");

    await test.step("An order without items cannot be approved", async () => {
      await page.goto(purchaseOrderUrl(pharmacy.id, order.id));
      await expect(
        page.getByText("No supply requests found", { exact: true }),
      ).toBeVisible();
      await expect(review).toBeVisible();
      await expect(approveButton(page)).toBeDisabled();
    });

    await test.step("Each picked item becomes a row with Quantity 1; Cancel clears the rows", async () => {
      await addFromItemList.click();
      await pickProductKnowledge(page, first.name);
      await expect(unsavedItemRows(page)).toHaveCount(1);
      await expect(unsavedItemRows(page).first()).toContainText(first.name);
      await expect(
        unsavedItemRows(page).first().getByRole("spinbutton"),
      ).toHaveValue("1");
      await addItem.click();
      await pickProductKnowledge(page, second.name);
      await expect(unsavedItemRows(page)).toHaveCount(2);
      // Mark as Approved waits until the rows are saved or cancelled.
      await expect(approveButton(page)).toHaveCount(0);
      await expect(review).toHaveCount(0);
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(unsavedItemRows(page)).toHaveCount(0);
      await expect(
        page.getByText("No supply requests found", { exact: true }),
      ).toBeVisible();
    });

    await test.step("Remove drops a row, and Save List saves the rest as Active items", async () => {
      await addFromItemList.click();
      await pickProductKnowledge(page, first.name);
      await addItem.click();
      await pickProductKnowledge(page, second.name);
      await unsavedItemRows(page)
        .filter({ hasText: second.name })
        .getByRole("button", { name: "Remove" })
        .click();
      await expect(unsavedItemRows(page)).toHaveCount(1);
      await unsavedItemRows(page).first().getByRole("spinbutton").fill("7");
      await page.getByRole("button", { name: /^Save List/ }).click();
      await expectAndDismissToast(page, "Supply requests created successfully");
      await expect(unsavedItemRows(page)).toHaveCount(0);
      await expect(savedItemRows(page)).toHaveCount(1);
      const cells = savedItemRows(page).first().getByRole("cell");
      await expect(cells).toHaveText([first.name, "7.00", "Active"]);
      await expect(review).toBeVisible();
      await expect(approveButton(page)).toBeEnabled();
      const items = await listItems(order.id);
      expect(
        items.map(({ item, quantity, status }) => ({
          name: item.name,
          quantity: Number(quantity),
          status,
        })),
      ).toEqual([{ name: first.name, quantity: 7, status: "active" }]);
    });

    await test.step("Mark as Approved makes the order Pending", async () => {
      await approveButton(page).click();
      await expectToast(page, "Order updated successfully");
      await expect(detailValue(page, "Status")).toHaveText("Pending");
      await expect(createDeliveryLink(page)).toBeVisible();
      await expect(addItem).toHaveCount(0);
      await expect(review).toHaveCount(0);
      await expect(savedItemRows(page)).toHaveCount(1);
      expect(await requestOrderStatus(order.id)).toBe("pending");
    });
  });

  test("the status menu follows the order status, and abandoning is final", async ({
    page,
  }) => {
    const productKnowledge = await createProductKnowledge();
    const order = await createPurchaseOrder();

    await test.step("A Draft order offers only Entered in Error and Abandoned", async () => {
      await page.goto(purchaseOrderUrl(pharmacy.id, order.id));
      await expect(detailValue(page, "Status")).toHaveText("Draft");
      await expect(approveButton(page)).toBeDisabled();
      await statusMenu(page).click();
      await expect(page.getByRole("menuitem")).toHaveText([
        "Mark as entered in error",
        "Mark as Abandoned",
      ]);
      await page.keyboard.press("Escape");
    });

    await test.step("A Pending order also offers Draft and Completed", async () => {
      await apiRequest("POST", `/api/v1/supply_request/`, {
        order: order.id,
        item: productKnowledge.id,
        status: "active",
        quantity: "3",
      });
      await page.reload();
      await expect(savedItemRows(page)).toHaveCount(1);
      await approveButton(page).click();
      await expectAndDismissToast(page, "Order updated successfully");
      await expect(detailValue(page, "Status")).toHaveText("Pending");
      await statusMenu(page).click();
      await expect(page.getByRole("menuitem")).toHaveText([
        "Mark as Draft",
        "Mark as Completed",
        "Mark as entered in error",
        "Mark as Abandoned",
      ]);
      await page.keyboard.press("Escape");
    });

    await test.step("Mark as Abandoned cancels the items", async () => {
      await chooseStatus(page, "Mark as Abandoned");
      await expectAndDismissToast(page, "Order updated successfully");
      await expect(detailValue(page, "Status")).toHaveText("Abandoned");
      await expect(createDeliveryLink(page)).toHaveCount(0);
      // The item list refreshes on reload (see stockRequestLifecycle.spec.ts).
      await page.reload();
      await expect(savedItemRows(page).getByRole("cell")).toHaveText([
        productKnowledge.name,
        "3.00",
        "Cancelled",
      ]);
      expect((await listItems(order.id)).map(({ status }) => status)).toEqual([
        "cancelled",
      ]);
    });

    await test.step("Care refuses any other status after Abandoned", async () => {
      for (const action of ["Mark as Draft", "Mark as entered in error"]) {
        await chooseStatus(page, action);
        await expectAndDismissToast(page, "Error updating order");
        await expect(detailValue(page, "Status")).toHaveText("Abandoned");
      }
      await page.reload();
      await expect(detailValue(page, "Status")).toHaveText("Abandoned");
      expect(await requestOrderStatus(order.id)).toBe("abandoned");
    });

    await test.step("Purchase Orders lists it under Completed", async () => {
      await openPurchaseOrders(page, "Requested");
      await expect(orderRow(page, order.name)).toHaveCount(0);
      await openPurchaseOrders(page, "Completed");
      await expect(orderRow(page, order.name)).toContainText("Abandoned");
    });
  });

  test("completing or entering a pending order in error closes it", async ({
    page,
  }) => {
    const productKnowledge = await createProductKnowledge();
    const [completed, mistaken] = await Promise.all([
      createPurchaseOrder({
        status: "pending",
        items: [{ productKnowledgeId: productKnowledge.id, quantity: 2 }],
      }),
      createPurchaseOrder({
        status: "pending",
        items: [
          { productKnowledgeId: productKnowledge.id, quantity: 4 },
          { productKnowledgeId: productKnowledge.id, quantity: 6 },
        ],
      }),
    ]);

    await test.step("Mark as Completed closes the order and leaves its items", async () => {
      await page.goto(purchaseOrderUrl(pharmacy.id, completed.id));
      await expect(createDeliveryLink(page)).toBeVisible();
      await chooseStatus(page, "Mark as Completed");
      await expectToast(page, "Order updated successfully");
      await expect(detailValue(page, "Status")).toHaveText("Completed");
      await expect(statusMenu(page)).toHaveCount(0);
      await expect(createDeliveryLink(page)).toHaveCount(0);
      await expect(page.getByRole("link", { name: /^Edit/ })).toBeVisible();
      await page.reload();
      await expect(savedItemRows(page).getByRole("cell")).toHaveText([
        productKnowledge.name,
        "2.00",
        "Active",
      ]);
    });

    await test.step("Mark as entered in error marks every item Entered in Error", async () => {
      await page.goto(purchaseOrderUrl(pharmacy.id, mistaken.id));
      await chooseStatus(page, "Mark as entered in error");
      await expectToast(page, "Order updated successfully");
      await expect(detailValue(page, "Status")).toHaveText("Entered in Error");
      await expect(statusMenu(page)).toHaveCount(0);
      await page.reload();
      await expect(savedItemRows(page)).toHaveCount(2);
      await expect(
        savedItemRows(page).filter({ hasText: "Entered in Error" }),
      ).toHaveCount(2);
    });

    await test.step("Both are listed under Completed", async () => {
      await openPurchaseOrders(page, "Requested");
      await expect(orderRow(page, completed.name)).toHaveCount(0);
      await expect(orderRow(page, mistaken.name)).toHaveCount(0);
      await openPurchaseOrders(page, "Completed");
      await expect(orderRow(page, completed.name)).toContainText("Completed");
      await expect(orderRow(page, mistaken.name)).toContainText(
        "Entered in Error",
      );
    });
  });

  test("edits the details in any status without changing status, supplier or destination", async ({
    page,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const supplier = await createSupplier();
    const order = await createPurchaseOrder({
      supplier: supplier.id,
      note: `Original note ${stamp}`,
      status: "abandoned",
    });
    const newName = `E2E Edited purchase ${stamp}`;
    const newNote = `Edited note ${stamp}`;
    const orderUrl = purchaseOrderUrl(pharmacy.id, order.id);
    const nameField = page.getByRole("textbox", { name: "Name", exact: true });
    const save = page.getByRole("button", { name: /^Save\b/ });

    await test.step("Edit opens the order's details without supplier or tags", async () => {
      await page.goto(orderUrl);
      await expect(detailValue(page, "Status")).toHaveText("Abandoned");
      await page.getByRole("link", { name: /^Edit/ }).click();
      await expect(page).toHaveURL(`${orderUrl}/edit`);
      await expect(
        page.getByRole("heading", { name: /^Edit Order/ }),
      ).toContainText("Abandoned");
      await expect(nameField).toHaveValue(order.name);
      await expect(page.getByRole("textbox", { name: /^Note/ })).toHaveValue(
        `Original note ${stamp}`,
      );
      await expect(
        page.getByText("Vendor/Distributor", { exact: true }),
      ).toHaveCount(0);
      await expect(page.getByText("Order Tags", { exact: true })).toHaveCount(
        0,
      );
    });

    await test.step("Cancel returns to the order", async () => {
      await page.getByRole("button", { name: /^Cancel/ }).click();
      await expect(page).toHaveURL(orderUrl);
      await page.getByRole("link", { name: /^Edit/ }).click();
      await expect(nameField).toHaveValue(order.name);
    });

    await test.step("A name is required", async () => {
      await nameField.fill("");
      await save.click();
      await expect(
        page.getByText("Name is required", { exact: true }),
      ).toBeVisible();
      await expect(page).toHaveURL(`${orderUrl}/edit`);
    });

    await test.step("Save keeps the new details", async () => {
      await nameField.fill(newName);
      await page.getByRole("combobox", { name: "Intent" }).click();
      await page.getByRole("option", { name: "Proposal", exact: true }).click();
      await page.getByRole("textbox", { name: /^Note/ }).fill(newNote);
      for (const option of ["Patient Care", "Central", "Urgent"]) {
        await page.getByRole("radio", { name: option, exact: true }).click();
      }
      await save.click();
      await expectToast(page, "Order updated successfully");
      await expect(page).toHaveURL(orderUrl);
      await expect(
        page.getByRole("heading", { name: newName, exact: true }),
      ).toBeVisible();
      await expect(detailValue(page, "Note")).toHaveText(newNote);
      await expect(detailValue(page, "Intent")).toHaveText("Proposal");
      await expect(detailValue(page, "Reason")).toHaveText("Patient Care");
      await expect(detailValue(page, "Category")).toHaveText("Central");
      await expect(detailValue(page, "Priority")).toHaveText("Urgent");
    });

    await test.step("Status, supplier and Deliver To stay", async () => {
      await expect(detailValue(page, "Status")).toHaveText("Abandoned");
      await expect(detailValue(page, "Supplier")).toHaveText(supplier.name);
      await expect(detailValue(page, "Deliver To")).toHaveText("Pharmacy");
      expect(await requestOrderStatus(order.id)).toBe("abandoned");
    });
  });

  test("finds a purchase order by supplier and priority and reads its details", async ({
    page,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const [supplier, otherSupplier] = await Promise.all([
      createSupplier(),
      createSupplier(),
    ]);
    const productKnowledge = await createProductKnowledge();
    const note = `Deliver before month end ${stamp}`;
    const order = await createPurchaseOrder({
      supplier: supplier.id,
      name: `E2E Find purchase ${stamp}`,
      note,
      priority: "urgent",
      category: "central",
      intent: "proposal",
      reason: "patient_care",
      items: [{ productKnowledgeId: productKnowledge.id, quantity: 4 }],
    });
    const otherOrder = await createPurchaseOrder({
      supplier: otherSupplier.id,
      name: `E2E Other purchase ${stamp}`,
    });
    const priorityFilter = page
      .locator('[data-slot="filter-select"]')
      .getByRole("button")
      .filter({ hasText: "Priority" });

    await test.step("Search by supplier leaves only that supplier's orders", async () => {
      await openPurchaseOrders(page, "Requested");
      await expect(orderRow(page, otherOrder.name)).toBeVisible();
      const list = waitForOrderList(page, "request", {
        destination: pharmacy.id,
        supplier: supplier.id,
      });
      await chooseAutocompleteOption(
        page,
        page.getByRole("combobox").filter({ hasText: "Search by supplier" }),
        "Search vendor",
        supplier.name,
      );
      await list;
      await expect(orderRow(page, otherOrder.name)).toHaveCount(0);
      await expect(page.getByRole("table").locator("tbody tr")).toHaveCount(1);
      const row = orderRow(page, order.name);
      await expect(row).toContainText(supplier.name);
      await expect(row).toContainText("Pharmacy");
      await expect(row).toContainText("Draft");
      await expect(row).toContainText("Urgent");
      await expect(row).toContainText("Admin User");
    });

    await test.step("A priority with no matching order shows No orders found", async () => {
      await priorityFilter.click();
      await page
        .getByRole("menuitemradio", { name: "STAT", exact: true })
        .click();
      await expect(
        page.getByText("No orders found", { exact: true }),
      ).toBeVisible();
      await priorityFilter.click();
      await page
        .getByRole("menuitemradio", { name: "Urgent", exact: true })
        .click();
      await expect(orderRow(page, order.name)).toBeVisible();
    });

    await test.step("See Details opens the order with its details and items", async () => {
      await orderRow(page, order.name)
        .getByRole("link", { name: "See Details" })
        .click();
      await expect(
        page.getByRole("heading", { name: order.name, exact: true }),
      ).toBeVisible();
      await expect(detailValue(page, "Deliver To")).toHaveText("Pharmacy");
      await expect(detailValue(page, "Supplier")).toHaveText(supplier.name);
      await expect(detailValue(page, "Priority")).toHaveText("Urgent");
      await expect(detailValue(page, "Status")).toHaveText("Draft");
      await expect(detailValue(page, "Created By")).toContainText("Admin User");
      await expect(detailValue(page, "Note")).toHaveText(note);
      await expect(detailValue(page, "Category")).toHaveText("Central");
      await expect(detailValue(page, "Intent")).toHaveText("Proposal");
      await expect(detailValue(page, "Reason")).toHaveText("Patient Care");
      await expect(
        detailValue(page, "Tags").getByRole("button", { name: "Add Tags" }),
      ).toBeVisible();
      await expect(
        page.getByRole("table").getByRole("columnheader"),
      ).toHaveText(["Item", "Quantity", "Status"]);
      await expect(savedItemRows(page).getByRole("cell")).toHaveText([
        productKnowledge.name,
        "4.00",
        "Active",
      ]);
      // A Draft order cannot be delivered yet.
      await expect(createDeliveryLink(page)).toHaveCount(0);
      await expect(page.getByRole("link", { name: /^Edit/ })).toBeVisible();
    });

    await test.step("Print opens the print preview, and Back returns", async () => {
      const orderUrl = purchaseOrderUrl(pharmacy.id, order.id);
      await page.getByRole("link", { name: /^Print/ }).click();
      await expect(page).toHaveURL(`${orderUrl}/print`);
      await expect(page.getByRole("button", { name: /^Print/ })).toBeVisible();
      await page.getByRole("button", { name: /^Back/ }).click();
      await expect(page).toHaveURL(orderUrl);
      expect(await requestOrderStatus(order.id)).toBe("draft");
    });
  });
});
