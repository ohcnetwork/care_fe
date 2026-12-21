import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import { apiList } from "tests/helper/api";
import {
  createStockRequest,
  setDeliveryOrderStatus,
  setRequestOrderStatus,
} from "tests/helper/inventory";
import {
  createDeliveryOrder,
  getLocationByName,
  locationPath,
  type SupplyLocation,
} from "tests/helper/supply";
import { getFacilityId } from "tests/support/facilityId";

/**
 * Filters > Date > Today on a location's Requests Raised (To Receive) and
 * Outgoing Deliveries (To Dispatch), as a staff member of the facility. The
 * fixtures' Central Stores has supplied the Pharmacy for months, so both
 * lists hold orders from earlier days; each test adds (once a day) an order
 * of its own made today.
 */

test.use({ storageState: "tests/.auth/staff.json" });

const facilityId = getFacilityId();
const FINISHED_STATUSES = "completed,abandoned,entered_in_error";
const TODAY_PREFIX = "E2E Date filter";

interface OrderRead {
  id: string;
  name: string;
  created_date: string;
}

interface DateListCase {
  /** The list's API path, e.g. "/order/request/". */
  apiPath: string;
  /** The list's filters other than the dates and the page. */
  params: Record<string, string>;
  /** The date parameters, in the URL and the API request. */
  after: string;
  before: string;
}

/** Midnight today and tomorrow in the browser's timezone, and today's date. */
async function today(page: Page) {
  return page.evaluate(() => {
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    const pad = (value: number) => String(value).padStart(2, "0");
    return {
      date: `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`,
      start: start.toISOString(),
      end: end.toISOString(),
    };
  });
}

/**
 * The first page of a list (14 orders, newest first, as the page loads it)
 * and the first order on it created before `start`.
 */
async function olderOrderOnFirstPage(list: DateListCase, start: string) {
  const params = new URLSearchParams({
    ...list.params,
    limit: "14",
    offset: "0",
  });
  const orders = await apiList<OrderRead>(
    `/api/v1/facility/${facilityId}${list.apiPath}?${params}`,
  );
  const older = orders.find(
    ({ created_date }) => new Date(created_date) < new Date(start),
  );
  if (!older) {
    throw new Error(
      `The first page of ${list.apiPath} ${params} has no order from before today; the fixtures' Central Stores orders are expected`,
    );
  }
  return older;
}

/** This test's order made today in the list, if an earlier run made one. */
async function todaysOwnOrder(list: DateListCase, start: string) {
  const params = new URLSearchParams({
    ...list.params,
    [list.after]: start,
    limit: "100",
  });
  return (
    await apiList<OrderRead>(
      `/api/v1/facility/${facilityId}${list.apiPath}?${params}`,
    )
  ).find(({ name }) => name.startsWith(TODAY_PREFIX));
}

/** The next list request of `list`, with or without the date bounds. */
function waitForList(page: Page, list: DateListCase, withDates: boolean) {
  return page.waitForResponse((response) => {
    const url = new URL(response.url());
    return (
      response.request().method() === "GET" &&
      url.pathname.endsWith(list.apiPath) &&
      Object.entries(list.params).every(
        ([key, value]) => url.searchParams.get(key) === value,
      ) &&
      url.searchParams.has(list.after) === withDates &&
      url.searchParams.has(list.before) === withDates
    );
  });
}

/**
 * The row of an order, found by its id in the row's details link: the
 * fixtures repeat order names.
 */
function rowOf(page: Page, order: OrderRead) {
  return page
    .getByRole("row")
    .filter({ has: page.locator(`a[href$="/${order.id}"]`) });
}

/** The Date filter's bar, once a date is chosen. */
function dateFilterBar(page: Page) {
  return page.getByRole("group", { name: "Date", exact: true });
}

/**
 * Picks Filters > Date > Today, checks the URL keeps today's date and that
 * only orders created today are listed, then that a reload keeps the filter
 * and Remove filter brings the older order back.
 */
async function checkTodayFilter(
  page: Page,
  list: DateListCase,
  orders: { today: OrderRead; older: OrderRead },
) {
  const { date, start, end } = await today(page);
  await expect(rowOf(page, orders.today)).toBeVisible();
  await expect(rowOf(page, orders.older)).toBeVisible();

  await test.step("Filters > Date > Today lists only today's orders", async () => {
    const filtered = waitForList(page, list, true);
    await page.getByRole("button", { name: "Filters", exact: true }).click();
    await page.getByRole("option", { name: "Date", exact: true }).click();
    await page.getByRole("menuitem", { name: "Today", exact: true }).click();
    const response = await filtered;
    await page.keyboard.press("Escape");
    const requested = new URL(response.url()).searchParams;
    expect(new Date(requested.get(list.after)!).toISOString()).toBe(start);
    expect(new Date(requested.get(list.before)!).toISOString()).toBe(end);
    const { results } = (await response.json()) as { results: OrderRead[] };
    expect(results.map(({ id }) => id)).toContain(orders.today.id);
    for (const order of results) {
      expect(new Date(order.created_date) >= new Date(start), order.name).toBe(
        true,
      );
    }
    await expect(page).toHaveURL(
      (url) =>
        url.searchParams.get(list.after) === date &&
        url.searchParams.get(list.before) === date,
    );
    await expect(dateFilterBar(page)).toBeVisible();
    await expect(rowOf(page, orders.today)).toBeVisible();
    await expect(rowOf(page, orders.older)).toHaveCount(0);
  });

  await test.step("Reloading keeps the dates in the URL and the filter", async () => {
    const reloaded = waitForList(page, list, true);
    await page.reload();
    await reloaded;
    await expect(page).toHaveURL(
      (url) =>
        url.searchParams.get(list.after) === date &&
        url.searchParams.get(list.before) === date,
    );
    await expect(dateFilterBar(page)).toBeVisible();
    await expect(rowOf(page, orders.today)).toBeVisible();
    await expect(rowOf(page, orders.older)).toHaveCount(0);
  });

  await test.step("Removing the filter brings the older orders back", async () => {
    const unfiltered = waitForList(page, list, false);
    await dateFilterBar(page)
      .getByRole("button", { name: "Remove filter" })
      .click();
    await unfiltered;
    await expect(page).toHaveURL(
      (url) =>
        !url.searchParams.has(list.after) && !url.searchParams.has(list.before),
    );
    await expect(dateFilterBar(page)).toHaveCount(0);
    await expect(rowOf(page, orders.older)).toBeVisible();
    await expect(rowOf(page, orders.today)).toBeVisible();
  });
}

test.describe("Transfer lists filtered by date", () => {
  let pharmacy: SupplyLocation;
  let centralStores: SupplyLocation;

  test.beforeAll(async () => {
    pharmacy = await getLocationByName("Pharmacy", facilityId);
    centralStores = await getLocationByName("Central Stores", facilityId);
  });

  test("Requests Raised keeps only today's requests with Today", async ({
    page,
  }) => {
    const list: DateListCase = {
      apiPath: "/order/request/",
      params: {
        destination: pharmacy.id,
        status: FINISHED_STATUSES,
        origin_isnull: "false",
      },
      after: "date_after",
      before: "date_before",
    };
    await page.goto(
      `${locationPath(pharmacy.id)}/inventory/internal/receive/orders`,
    );
    const { start } = await today(page);
    let todays = await todaysOwnOrder(list, start);
    if (!todays) {
      const request = await createStockRequest({
        origin: centralStores.id,
        destination: pharmacy.id,
        name: `${TODAY_PREFIX} request ${faker.string.alphanumeric(8)}`,
      });
      await setRequestOrderStatus(facilityId, request.id, "abandoned");
      todays = { ...request, created_date: new Date().toISOString() };
    }
    const older = await olderOrderOnFirstPage(list, start);

    const completed = waitForList(page, list, false);
    await page.getByRole("tab", { name: "Completed", exact: true }).click();
    await completed;
    await checkTodayFilter(page, list, { today: todays, older });
  });

  test("Outgoing Deliveries keeps only today's deliveries with Today", async ({
    page,
  }) => {
    const list: DateListCase = {
      apiPath: "/order/delivery/",
      params: { origin: centralStores.id, status: FINISHED_STATUSES },
      after: "created_date_after",
      before: "created_date_before",
    };
    await page.goto(
      `${locationPath(centralStores.id)}/inventory/internal/dispatch/deliveries`,
    );
    const { start } = await today(page);
    let todays = await todaysOwnOrder(list, start);
    if (!todays) {
      const delivery = await createDeliveryOrder({
        origin: centralStores.id,
        destination: pharmacy.id,
        name: `${TODAY_PREFIX} delivery ${faker.string.alphanumeric(8)}`,
      });
      await setDeliveryOrderStatus(facilityId, delivery.id, "abandoned");
      todays = { ...delivery, created_date: new Date().toISOString() };
    }
    const older = await olderOrderOnFirstPage(list, start);

    const completed = waitForList(page, list, false);
    await page.getByRole("tab", { name: "Completed", exact: true }).click();
    await completed;
    await checkTodayFilter(page, list, { today: todays, older });
  });
});
