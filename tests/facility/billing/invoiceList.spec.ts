import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  endOfDay,
  format,
  isWithinInterval,
  parse,
  startOfDay,
  subDays,
} from "date-fns";
import {
  addDefinitionChargeItems,
  chargeItemTitle,
  createBillingPatient,
  createDraftInvoice,
} from "tests/helper/invoices";
import {
  applyCustomDateFilterRange,
  applyDateFilterPreset,
  applyFacilityUserFilter,
  clearAllMultiFilters,
  clearSelectedMultiFilter,
  expectNoSelectedMultiFilters,
  expectSelectedMultiFilter,
  fillCustomDateFilterRange,
} from "tests/helper/multiFilter";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

const DATE_CELL_FORMAT = "dd/MM/yy, hh:mm a";

const getDateQueryParam = (daysAgo: number) =>
  format(subDays(new Date(), daysAgo), "yyyy-MM-dd");

const getDateRangeLabel = (after: string, before: string) => {
  const from = parse(after, "yyyy-MM-dd", new Date());
  const to = parse(before, "yyyy-MM-dd", new Date());
  const fmt = from.getFullYear() !== to.getFullYear() ? "d MMM yy" : "d MMM";
  return `${format(from, fmt)} - ${format(to, fmt)}`;
};

const invoiceRows = (page: Page) =>
  page.locator('[data-slot="table-body"] [data-slot="table-row"]');

const invoiceDateCell = (row: Locator) =>
  row.locator('[data-slot="table-cell"]').nth(1);

/**
 * Sets Created by to the signed-in admin ("Admin User"), found by search:
 * once other specs have added more than 20 users to the facility, "Mine" may
 * be missing (see the fixme test below).
 */
async function applyAdminCreatedByFilter(page: Page) {
  await applyFacilityUserFilter(
    page,
    /created by/i,
    "Admin User",
    /Admin User\s*\(Me\)/,
  );
  await expectSelectedMultiFilter(page, /created by/i, "Admin User");
}

async function waitForInvoiceRows(page: Page) {
  await page.locator('[data-slot="table-body"]').waitFor({ state: "visible" });
  await expect(invoiceRows(page).first()).toBeVisible();
}

async function expectInvoiceDatesWithinRange(
  page: Page,
  after: string,
  before: string,
) {
  const rangeStart = startOfDay(parse(after, "yyyy-MM-dd", new Date()));
  const rangeEnd = endOfDay(parse(before, "yyyy-MM-dd", new Date()));
  const count = await invoiceRows(page).count();

  expect(count).toBeGreaterThan(0);

  for (let i = 0; i < count; i += 1) {
    const cellText = (
      await invoiceDateCell(invoiceRows(page).nth(i)).innerText()
    ).trim();
    const rowDate = parse(cellText, DATE_CELL_FORMAT, new Date());

    expect(
      isWithinInterval(rowDate, { start: rangeStart, end: rangeEnd }),
      `row ${i} date "${cellText}" should be within ${after}..${before}`,
    ).toBeTruthy();
  }
}

test.describe("Invoice List", () => {
  let facilityId: string;

  test.beforeAll(async () => {
    facilityId = getFacilityId();
    // An invoice created today (by admin), so the list and the date filters
    // up to today have a row without relying on other specs' data.
    const patient = await createBillingPatient(facilityId, "Invoice List");
    const [item] = await addDefinitionChargeItems(facilityId, patient, [
      { title: chargeItemTitle("Invoice list"), amount: "100" },
    ]);
    await createDraftInvoice(facilityId, patient.account.id, [item.id]);
  });

  const listUrl = (params: Record<string, string> = {}) => {
    const search = new URLSearchParams(params).toString();
    return `/facility/${facilityId}/billing/invoices${search ? `?${search}` : ""}`;
  };

  test("should list invoices before any date filter is applied", async ({
    page,
  }) => {
    await page.goto(listUrl());
    await waitForInvoiceRows(page);

    await expect(
      page.getByRole("columnheader", { name: /invoice number/i }),
    ).toBeVisible();
    await expect(
      page.getByRole("columnheader", { name: /invoice date/i }),
    ).toBeVisible();
    await expect(
      page.getByRole("columnheader", { name: /status/i }),
    ).toBeVisible();
    await expect(
      invoiceRows(page).first().locator('[data-slot="badge"]').first(),
    ).toBeVisible();
    await expect(page).not.toHaveURL(/created_date_after=/);
    await expect(page).not.toHaveURL(/created_date_before=/);
  });

  test.describe("Date Filter", () => {
    test("should filter invoices by selecting the last 7 days preset", async ({
      page,
    }) => {
      const after = getDateQueryParam(7);
      const before = getDateQueryParam(0);

      await page.goto(listUrl());
      await waitForInvoiceRows(page);
      await applyDateFilterPreset(page, /invoice date/i, /last 7 days/i);

      await expect(page).toHaveURL(new RegExp(`created_date_after=${after}`));
      await expect(page).toHaveURL(new RegExp(`created_date_before=${before}`));
      await expectSelectedMultiFilter(page, /invoice date/i, /last 7 days/i);
      await waitForInvoiceRows(page);
      await expectInvoiceDatesWithinRange(page, after, before);
    });

    test("should filter invoices by selecting a custom date range", async ({
      page,
    }) => {
      const after = getDateQueryParam(32);
      const before = getDateQueryParam(0);

      await page.goto(listUrl());
      await waitForInvoiceRows(page);
      await applyCustomDateFilterRange(page, /invoice date/i, after, before);

      await expect(page).toHaveURL(new RegExp(`created_date_after=${after}`));
      await expect(page).toHaveURL(new RegExp(`created_date_before=${before}`));
      await expectSelectedMultiFilter(
        page,
        /invoice date/i,
        getDateRangeLabel(after, before),
      );
      await waitForInvoiceRows(page);
      await expectInvoiceDatesWithinRange(page, after, before);
    });

    test("should clear the applied date filter", async ({ page }) => {
      const after = getDateQueryParam(32);
      const before = getDateQueryParam(0);

      await page.goto(listUrl());
      await waitForInvoiceRows(page);
      await applyCustomDateFilterRange(page, /invoice date/i, after, before);

      await expect(page).toHaveURL(new RegExp(`created_date_after=${after}`));
      await expect(page).toHaveURL(new RegExp(`created_date_before=${before}`));
      await expectSelectedMultiFilter(page, /invoice date/i);

      await clearSelectedMultiFilter(page, /invoice date/i);

      await expectNoSelectedMultiFilters(page);
      await expect(page).not.toHaveURL(/created_date_after=/);
      await expect(page).not.toHaveURL(/created_date_before=/);
      await waitForInvoiceRows(page);
    });

    test("should clear all applied filters", async ({ page }) => {
      const after = getDateQueryParam(32);
      const before = getDateQueryParam(0);

      await page.goto(listUrl());
      await waitForInvoiceRows(page);
      await applyAdminCreatedByFilter(page);
      await applyCustomDateFilterRange(page, /invoice date/i, after, before);

      await expectSelectedMultiFilter(page, /created by/i);
      await expectSelectedMultiFilter(page, /invoice date/i);
      await expect(page).toHaveURL(/created_by=/);
      await expect(page).toHaveURL(new RegExp(`created_date_after=${after}`));
      await expect(page).toHaveURL(new RegExp(`created_date_before=${before}`));

      await clearAllMultiFilters(page);

      await expectNoSelectedMultiFilters(page);
      await expect(page).not.toHaveURL(/created_by=/);
      await expect(page).not.toHaveURL(/created_date_after=/);
      await expect(page).not.toHaveURL(/created_date_before=/);
      await waitForInvoiceRows(page);
    });

    test("should restore the date filter from the URL", async ({ page }) => {
      const after = getDateQueryParam(32);
      const before = getDateQueryParam(0);

      await page.goto(
        listUrl({ created_date_after: after, created_date_before: before }),
      );
      await waitForInvoiceRows(page);

      await expectSelectedMultiFilter(
        page,
        /invoice date/i,
        getDateRangeLabel(after, before),
      );
      await expectInvoiceDatesWithinRange(page, after, before);
    });

    test("should say which end a one-sided date filter has", async ({
      page,
    }) => {
      const date = getDateQueryParam(32);
      const day = parse(date, "yyyy-MM-dd", new Date());
      const thisYear = day.getFullYear() === new Date().getFullYear();
      const label = format(day, thisYear ? "d MMM" : "d MMM yy");

      await test.step("A start date alone reads On or after", async () => {
        await page.goto(listUrl({ created_date_after: date }));
        await expectSelectedMultiFilter(
          page,
          /invoice date/i,
          `On or after ${label}`,
        );
      });

      await test.step("An end date alone reads On or before", async () => {
        await page.goto(listUrl({ created_date_before: date }));
        await expectSelectedMultiFilter(
          page,
          /invoice date/i,
          `On or before ${label}`,
        );
      });
    });

    test("should apply a filled custom range when the picker is dismissed", async ({
      page,
    }) => {
      const after = getDateQueryParam(32);
      const before = getDateQueryParam(0);
      const heading = page.getByRole("heading", {
        name: /invoice management/i,
      });

      await page.goto(listUrl());
      await waitForInvoiceRows(page);

      await test.step("Escape discards the range", async () => {
        await fillCustomDateFilterRange(page, /invoice date/i, after, before);
        // Escape in a date box clears that box, so leave the boxes first.
        await page
          .locator('[data-slot="date-range-picker"]')
          .getByRole("button", { name: /^apply$/i })
          .focus();
        await page.keyboard.press("Escape");
        await expect(
          page.locator('[data-slot="date-range-picker"]'),
        ).toBeHidden();
        await expectNoSelectedMultiFilters(page);
        await expect(page).not.toHaveURL(/created_date_after=/);
      });

      await test.step("Pressing Add filter applies it", async () => {
        await fillCustomDateFilterRange(page, /invoice date/i, after, before);
        await page.getByRole("button", { name: /^add filter$/i }).click();

        await expect(
          page.locator('[data-slot="date-range-picker"]'),
        ).toBeHidden();
        await expect(page).toHaveURL(new RegExp(`created_date_after=${after}`));
        await expect(page).toHaveURL(
          new RegExp(`created_date_before=${before}`),
        );
        await page.keyboard.press("Escape");
        await expectSelectedMultiFilter(
          page,
          /invoice date/i,
          getDateRangeLabel(after, before),
        );

        await clearAllMultiFilters(page);
        await expectNoSelectedMultiFilters(page);
        await expect(page).not.toHaveURL(/created_date_after=/);
      });

      await test.step("A press outside applies it", async () => {
        await fillCustomDateFilterRange(page, /invoice date/i, after, before);
        await heading.click();

        await expect(page).toHaveURL(new RegExp(`created_date_after=${after}`));
        await expect(page).toHaveURL(
          new RegExp(`created_date_before=${before}`),
        );
        await expectSelectedMultiFilter(
          page,
          /invoice date/i,
          getDateRangeLabel(after, before),
        );
      });
    });

    test("should show an empty state when no invoice falls in the selected range", async ({
      page,
    }) => {
      // Invoices are never dated after today, so this range is empty whatever
      // history the fixtures seed.
      await page.goto(
        listUrl({
          created_date_after: getDateQueryParam(-40),
          created_date_before: getDateQueryParam(-41),
        }),
      );

      await expect(page.getByText(/no invoices/i)).toBeVisible();
      await expect(invoiceRows(page)).toHaveCount(0);
    });

    test("should have created-by filter after applying a date filter", async ({
      page,
    }) => {
      const after = getDateQueryParam(32);
      const before = getDateQueryParam(0);

      await page.goto(listUrl());
      await waitForInvoiceRows(page);
      await applyAdminCreatedByFilter(page);

      await applyCustomDateFilterRange(page, /invoice date/i, after, before);

      await expectSelectedMultiFilter(page, /created by/i);
      await expectSelectedMultiFilter(
        page,
        /invoice date/i,
        getDateRangeLabel(after, before),
      );
      await expect(page).toHaveURL(/created_by=/);
      await expect(page).toHaveURL(new RegExp(`created_date_after=${after}`));
      await expect(page).toHaveURL(new RegExp(`created_date_before=${before}`));
      await waitForInvoiceRows(page);
      await expectInvoiceDatesWithinRange(page, after, before);
    });
  });
});
