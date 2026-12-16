import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import { apiList } from "tests/helper/api";
import { createTagConfig } from "tests/helper/billing";
import { createStockRequest } from "tests/helper/inventory";
import { createLocation } from "tests/helper/locations";
import { getPharmacyLocation } from "tests/helper/pharmacy";
import {
  createProductKnowledge,
  detailValue,
  getLocationByName,
  locationPath,
  orderRow,
  requestOrderStatus,
  stockRequestUrl,
  type SupplyLocation,
  waitForOrderList,
} from "tests/helper/supply";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

const facilityId = getFacilityId();

let pharmacy: SupplyLocation;
let lab: SupplyLocation;

test.beforeAll(async () => {
  pharmacy = await getPharmacyLocation(facilityId);
  lab = await getLocationByName("Bio-Chemistry Lab", facilityId);
});

/** The status menu (⋮) of a stock request; it has no accessible name. */
function statusMenu(page: Page) {
  return page.locator(
    '[data-slot="dropdown-menu-trigger"]:has(.care-l-ellipsis-v)',
  );
}

/** The requested items of a stock request page. */
function itemRows(page: Page) {
  return page
    .getByRole("table")
    .filter({ has: page.getByRole("columnheader", { name: "Quantity" }) })
    .locator("tbody tr");
}

const RAISED_STATUSES = {
  Requested: "draft,pending",
  Completed: "completed,abandoned,entered_in_error",
};
const DISPATCH_STATUSES = { Pending: "pending", Completed: "completed" };

/**
 * Waits for a request list's rows or its empty state. The loading skeleton
 * is a table too, but without column names.
 */
async function expectRequestListRendered(page: Page) {
  await expect(
    page
      .getByRole("columnheader", { name: "Status", exact: true })
      .or(page.getByText("No orders found", { exact: true })),
  ).toBeVisible();
}

/**
 * Opens a status tab of a To Receive or To Dispatch request list and waits
 * for its rows, so a missing row means the request is not listed there.
 */
async function openRequestList(
  page: Page,
  opts: {
    path: string;
    description: string;
    location: Record<string, string>;
    tab: string;
    status: string;
    firstStatus: string;
  },
) {
  const firstList = waitForOrderList(page, "request", {
    ...opts.location,
    status: opts.firstStatus,
  });
  await page.goto(opts.path);
  await expect(page.getByText(opts.description)).toBeVisible();
  await firstList;
  if (opts.status !== opts.firstStatus) {
    const list = waitForOrderList(page, "request", {
      ...opts.location,
      status: opts.status,
    });
    await page.getByRole("tab", { name: opts.tab, exact: true }).click();
    await list;
  }
  await expect(
    page.getByRole("tab", { name: opts.tab, exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await expectRequestListRendered(page);
}

/** Opens the requesting location's list of raised requests on `tab`. */
function openRequestsRaised(page: Page, tab: keyof typeof RAISED_STATUSES) {
  return openRequestList(page, {
    path: `${locationPath(lab.id)}/inventory/internal/receive`,
    description:
      "These items have been requested from other stores and are pending dispatch.",
    location: { destination: lab.id },
    tab,
    status: RAISED_STATUSES[tab],
    firstStatus: RAISED_STATUSES.Requested,
  });
}

/** Opens the sending location's Requests to Dispatch list on `tab`. */
function openRequestsToDispatch(
  page: Page,
  tab: keyof typeof DISPATCH_STATUSES,
) {
  return openRequestList(page, {
    path: `${locationPath(pharmacy.id)}/inventory/internal/dispatch`,
    description:
      "All requests below are to be dispatched from Pharmacy to other locations.",
    location: { origin: pharmacy.id },
    tab,
    status: DISPATCH_STATUSES[tab],
    firstStatus: DISPATCH_STATUSES.Pending,
  });
}

async function chooseStatus(page: Page, action: string) {
  await statusMenu(page).click();
  await page.getByRole("menuitem", { name: action, exact: true }).click();
}

test.describe("Stock request lifecycle", () => {
  test("raises a Draft request that the sending location does not see yet", async ({
    page,
    request,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const name = `E2E Raise request ${stamp}`;
    const unusedLocation = await createLocation(request, facilityId, {
      name: `E2E No inventory ${stamp}`,
      inventoryUsage: "none",
    });

    await test.step("A request needs a name", async () => {
      await openRequestsRaised(page, "Requested");
      await page.getByRole("link", { name: /^Raise Stock Request/ }).click();
      await expect(
        page.getByRole("heading", { name: /^Create Order/ }),
      ).toBeVisible();
      await page.getByRole("button", { name: /^Create\b/ }).click();
      await expect(page.getByText("Name is required")).toBeVisible();
      await expect(page).toHaveURL(
        /\/inventory\/internal\/receive\/orders\/new$/,
      );
    });

    await test.step("Deliver From offers only other inventory locations", async () => {
      const deliverFrom = page
        .getByRole("combobox")
        .filter({ hasText: "Select Location" });
      await deliverFrom.click();
      const search = page.getByRole("combobox", { name: "Search location" });
      for (const excluded of [lab.name, unusedLocation.name]) {
        await search.fill(excluded);
        await expect(page.getByText("No location found")).toBeVisible();
        await expect(
          page.getByRole("option", { name: excluded, exact: true }),
        ).toHaveCount(0);
      }
      await search.fill("Pharmacy");
      await page.getByRole("option", { name: "Pharmacy", exact: true }).click();
      await expect(deliverFrom).toHaveCount(0);
      await expect(
        page.getByRole("combobox").filter({ hasText: "Pharmacy" }),
      ).toBeVisible();
    });

    await test.step("Create saves a Draft request with the default details", async () => {
      await page.getByRole("textbox", { name: "Name" }).fill(name);
      await page.getByRole("button", { name: /^Create\b/ }).click();
      await expectToast(page, "Order created successfully");
      await expect(
        page.getByRole("heading", { name, exact: true }),
      ).toBeVisible();
      await expect(detailValue(page, "Status")).toHaveText("Draft");
      await expect(detailValue(page, "Deliver To")).toHaveText(lab.name);
      await expect(detailValue(page, "Origin")).toHaveText("Pharmacy");
      await expect(detailValue(page, "Priority")).toHaveText("Routine");
      await expect(detailValue(page, "Category")).toHaveText("Non Stock");
      await expect(detailValue(page, "Intent")).toHaveText("Order");
      await expect(detailValue(page, "Reason")).toHaveText("Ward Stock");
      await expect(page.getByText("No supply requests found")).toBeVisible();
      await expect(
        page.getByRole("combobox").filter({ hasText: "Add from Item List" }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: /^Mark as Approved/ }),
      ).toBeDisabled();
    });

    await test.step("The requesting location lists it; the sender does not", async () => {
      await openRequestsRaised(page, "Requested");
      await expect(orderRow(page, name)).toContainText("Draft");
      await openRequestsToDispatch(page, "Pending");
      await expect(orderRow(page, name)).toHaveCount(0);
      await openRequestsToDispatch(page, "Completed");
      await expect(orderRow(page, name)).toHaveCount(0);
    });
  });

  // Expected: Create without Deliver From shows "Origin is required" (doc
  // raise-supply-request). Actual: the field starts undefined
  // (RequestOrderForm.tsx:184), so zod shows its generic "Required" instead
  // of the schema's message (:80).
  test.fixme("a stock request needs a location to deliver from", async ({
    page,
  }) => {
    await page.goto(
      `${locationPath(lab.id)}/inventory/internal/receive/orders/new`,
    );
    await page
      .getByRole("textbox", { name: "Name" })
      .fill(`E2E No origin ${faker.string.alphanumeric(8)}`);
    await page.getByRole("button", { name: /^Create\b/ }).click();
    await expect(page.getByText("Origin is required")).toBeVisible();
  });

  test("edits a stock request at the receiving location only", async ({
    page,
  }) => {
    test.slow();
    const stamp = faker.string.alphanumeric(8);
    const productKnowledge = await createProductKnowledge();
    const stockRequest = await createStockRequest({
      origin: pharmacy.id,
      destination: lab.id,
      status: "pending",
      name: `E2E Edit request ${stamp}`,
      note: `For the weekend shift ${stamp}`,
      priority: "urgent",
      items: [{ productKnowledgeId: productKnowledge.id, quantity: 4 }],
    });
    const tag = await createTagConfig(facilityId, {
      resource: "supply_request_order",
      display: `E2E Request tag ${stamp}`,
    });

    await test.step("The sender sees the request to dispatch without Edit or the status menu", async () => {
      await openRequestsToDispatch(page, "Pending");
      const row = orderRow(page, stockRequest.name);
      await expect(row).toContainText("Pharmacy");
      await expect(row).toContainText(lab.name);
      await expect(row).toContainText("Pending");
      await expect(row).toContainText("Urgent");
      await row.getByRole("link", { name: "See Details" }).click();
      await expect(
        page.getByRole("heading", { name: stockRequest.name, exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Items to Dispatch" }),
      ).toBeVisible();
      await expect(itemRows(page)).toHaveCount(1);
      await expect(itemRows(page)).toContainText(productKnowledge.name);
      await expect(itemRows(page)).toContainText("4");
      await expect(
        page.getByRole("link", { name: /^Create Delivery Order/ }),
      ).toBeVisible();
      await expect(page.getByRole("link", { name: /^Edit\b/ })).toHaveCount(0);
      await expect(statusMenu(page)).toHaveCount(0);
    });

    await test.step("The requesting location sees the request details", async () => {
      await page.goto(stockRequestUrl(lab.id, stockRequest.id, "receive"));
      await expect(
        page.getByRole("heading", { name: "Requested Items" }),
      ).toBeVisible();
      await expect(detailValue(page, "Deliver To")).toHaveText(lab.name);
      await expect(detailValue(page, "Origin")).toHaveText("Pharmacy");
      await expect(detailValue(page, "Priority")).toHaveText("Urgent");
      await expect(detailValue(page, "Status")).toHaveText("Pending");
      await expect(detailValue(page, "Created By")).toContainText("Admin User");
      await expect(detailValue(page, "Note")).toHaveText(
        `For the weekend shift ${stamp}`,
      );
      await expect(detailValue(page, "Category")).toHaveText("Non Stock");
      await expect(detailValue(page, "Intent")).toHaveText("Order");
      await expect(detailValue(page, "Reason")).toHaveText("Ward Stock");
      await expect(
        page.getByRole("link", { name: /^Create Delivery Order/ }),
      ).toHaveCount(0);
    });

    const newName = `E2E Edited request ${stamp}`;

    await test.step("Edit saves the details but not the status or origin", async () => {
      await page.getByRole("link", { name: /^Edit\b/ }).click();
      await expect(
        page.getByRole("heading", { name: /^Edit Order/ }),
      ).toBeVisible();
      await expect(page.getByRole("textbox", { name: "Name" })).toHaveValue(
        stockRequest.name,
      );
      await expect(page.getByText("Deliver From", { exact: true })).toHaveCount(
        0,
      );
      await page.getByRole("textbox", { name: "Name" }).fill(newName);
      await page.getByRole("radio", { name: "ASAP" }).click();
      await page.getByRole("button", { name: /^Save\b/ }).click();
      await expectToast(page, "Order updated successfully");
      await expect(
        page.getByRole("heading", { name: newName, exact: true }),
      ).toBeVisible();
      await expect(detailValue(page, "Priority")).toHaveText("ASAP");
      await expect(detailValue(page, "Status")).toHaveText("Pending");
      await expect(detailValue(page, "Origin")).toHaveText("Pharmacy");
      expect(await requestOrderStatus(stockRequest.id)).toBe("pending");
    });

    await test.step("A tag added to the request shows on its card", async () => {
      await page.getByRole("button", { name: "Add Tags", exact: true }).click();
      await page.getByText(tag.display, { exact: true }).click();
      await expectToast(page, "Tags updated successfully");
      await page.keyboard.press("Escape");
      await expect(page.getByRole("menu")).toBeHidden();
      await expect(detailValue(page, "Tags")).toContainText(tag.display);
    });

    await test.step("A priority with no requests shows the empty list", async () => {
      await openRequestsRaised(page, "Requested");
      await expect(orderRow(page, newName)).toContainText("ASAP");
      await page.getByRole("button", { name: "Filters", exact: true }).click();
      await page.getByRole("option", { name: "Priority", exact: true }).click();
      const filtered = waitForOrderList(page, "request", {
        destination: lab.id,
        priority: "stat",
      });
      await page.getByRole("option", { name: "STAT", exact: true }).click();
      await filtered;
      await page.keyboard.press("Escape");
      await expect(page).toHaveURL(/[?&]priority=stat(&|$)/);
      await expectRequestListRendered(page);
      await expect(orderRow(page, newName)).toHaveCount(0);
    });
  });

  test("the status decides where the request is listed at each location", async ({
    page,
  }) => {
    test.slow();
    const productKnowledge = await createProductKnowledge();
    const stockRequest = await createStockRequest({
      origin: pharmacy.id,
      destination: lab.id,
      items: [{ productKnowledgeId: productKnowledge.id, quantity: 3 }],
    });
    const requestPage = stockRequestUrl(lab.id, stockRequest.id, "receive");
    const approve = page.getByRole("button", { name: /^Mark as Approved/ });

    await test.step("Approving a Draft request sends it to the sender", async () => {
      await page.goto(requestPage);
      await expect(detailValue(page, "Status")).toHaveText("Draft");
      await statusMenu(page).click();
      await expect(page.getByRole("menuitem")).toHaveText([
        "Mark as entered in error",
        "Mark as Abandoned",
      ]);
      await page.keyboard.press("Escape");
      await approve.click();
      await expectAndDismissToast(page, "Order updated successfully");
      await expect(detailValue(page, "Status")).toHaveText("Pending");
      await expect(approve).toHaveCount(0);
      await openRequestsRaised(page, "Requested");
      await expect(orderRow(page, stockRequest.name)).toContainText("Pending");
      await openRequestsToDispatch(page, "Pending");
      await expect(orderRow(page, stockRequest.name)).toContainText("Pending");
    });

    await test.step("Mark as Draft takes it back for more items", async () => {
      await page.goto(requestPage);
      await statusMenu(page).click();
      await expect(page.getByRole("menuitem")).toHaveText([
        "Mark as Draft",
        "Mark as Completed",
        "Mark as entered in error",
        "Mark as Abandoned",
      ]);
      await page.getByRole("menuitem", { name: "Mark as Draft" }).click();
      await expectAndDismissToast(page, "Order updated successfully");
      await expect(detailValue(page, "Status")).toHaveText("Draft");
      await expect(
        page.getByText("Review and finalise this request order"),
      ).toBeVisible();
      await expect(
        page.getByRole("combobox").filter({ hasText: "Add Item" }),
      ).toBeVisible();
      await openRequestsToDispatch(page, "Pending");
      await expect(orderRow(page, stockRequest.name)).toHaveCount(0);
    });

    await test.step("A completed request is Completed at both locations", async () => {
      await page.goto(requestPage);
      await approve.click();
      await expectAndDismissToast(page, "Order updated successfully");
      await expect(detailValue(page, "Status")).toHaveText("Pending");
      await chooseStatus(page, "Mark as Completed");
      await expectToast(page, "Order updated successfully");
      await expect(detailValue(page, "Status")).toHaveText("Completed");
      await expect(statusMenu(page)).toHaveCount(0);
      await openRequestsRaised(page, "Completed");
      await expect(orderRow(page, stockRequest.name)).toContainText(
        "Completed",
      );
      await openRequestsToDispatch(page, "Completed");
      const row = orderRow(page, stockRequest.name);
      await expect(row).toContainText("Completed");
      // The sender can still send stock against a completed request.
      await row.getByRole("link", { name: "See Details" }).click();
      await expect(
        page.getByRole("link", { name: /^Create Delivery Order/ }),
      ).toBeVisible();
    });

    await test.step("A request entered in error leaves the sender's lists", async () => {
      const mistaken = await createStockRequest({
        origin: pharmacy.id,
        destination: lab.id,
        status: "pending",
        items: [{ productKnowledgeId: productKnowledge.id, quantity: 2 }],
      });
      await page.goto(stockRequestUrl(lab.id, mistaken.id, "receive"));
      await chooseStatus(page, "Mark as entered in error");
      await expectToast(page, "Order updated successfully");
      await expect(detailValue(page, "Status")).toHaveText("Entered in Error");
      // The item list refreshes on reload (see the fixme test below).
      await page.reload();
      await expect(itemRows(page)).toContainText("Entered in Error");
      await expect(statusMenu(page)).toHaveCount(0);
      await openRequestsRaised(page, "Completed");
      await expect(orderRow(page, mistaken.name)).toContainText(
        "Entered in Error",
      );
      for (const tab of ["Pending", "Completed"] as const) {
        await openRequestsToDispatch(page, tab);
        await expect(orderRow(page, mistaken.name)).toHaveCount(0);
      }
    });
  });

  test("abandoning cancels every item and cannot be undone", async ({
    page,
  }) => {
    const [first, second] = await Promise.all([
      createProductKnowledge(),
      createProductKnowledge(),
    ]);
    const stockRequest = await createStockRequest({
      origin: pharmacy.id,
      destination: lab.id,
      status: "pending",
      items: [
        { productKnowledgeId: first.id, quantity: 5 },
        { productKnowledgeId: second.id, quantity: 7 },
      ],
    });

    await page.goto(stockRequestUrl(lab.id, stockRequest.id, "receive"));
    await expect(itemRows(page)).toHaveCount(2);
    await expect(itemRows(page).filter({ hasText: "Active" })).toHaveCount(2);

    await test.step("Mark as Abandoned cancels both requested items", async () => {
      await chooseStatus(page, "Mark as Abandoned");
      await expectAndDismissToast(page, "Order updated successfully");
      await expect(detailValue(page, "Status")).toHaveText("Abandoned");
      // The item list refreshes on reload (see the fixme test below).
      await page.reload();
      await expect(itemRows(page).filter({ hasText: "Cancelled" })).toHaveCount(
        2,
      );
      const items = await apiList<{ status: string }>(
        `/api/v1/supply_request/?order=${stockRequest.id}&limit=10`,
      );
      expect(items.map(({ status }) => status)).toEqual([
        "cancelled",
        "cancelled",
      ]);
    });

    await test.step("An abandoned request cannot go back to Draft", async () => {
      await chooseStatus(page, "Mark as Draft");
      await expectToast(page, "Error updating order");
      await page.reload();
      await expect(detailValue(page, "Status")).toHaveText("Abandoned");
      expect(await requestOrderStatus(stockRequest.id)).toBe("abandoned");
    });

    await test.step("It is listed as completed by the requester and gone from the sender", async () => {
      await openRequestsRaised(page, "Completed");
      await expect(orderRow(page, stockRequest.name)).toContainText(
        "Abandoned",
      );
      for (const tab of ["Pending", "Completed"] as const) {
        await openRequestsToDispatch(page, tab);
        await expect(orderRow(page, stockRequest.name)).toHaveCount(0);
      }
    });
  });

  // Expected: once Mark as Abandoned succeeds, the requested items show
  // "Cancelled" (doc update-supply-request-status). Actual: the status
  // update only refetches the order (RequestOrderShow.tsx:101-104), so the
  // items keep showing "Active" until the page is reloaded.
  test.fixme("abandoning shows the cancelled items without a reload", async ({
    page,
  }) => {
    const productKnowledge = await createProductKnowledge();
    const stockRequest = await createStockRequest({
      origin: pharmacy.id,
      destination: lab.id,
      status: "pending",
      items: [{ productKnowledgeId: productKnowledge.id, quantity: 5 }],
    });
    await page.goto(stockRequestUrl(lab.id, stockRequest.id, "receive"));
    await expect(itemRows(page)).toContainText("Active");
    await chooseStatus(page, "Mark as Abandoned");
    await expectToast(page, "Order updated successfully");
    await expect(itemRows(page)).toContainText("Cancelled");
  });
});
