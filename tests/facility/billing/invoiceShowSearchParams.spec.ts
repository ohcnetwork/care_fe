import { expect, test, type Page } from "@playwright/test";
import { getApiHeaders, getApiUrl } from "tests/helper/utils";

import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

// The invoice page reads `sourceUrl` (the page that opened it) with a typed
// search schema (`invoiceShowSearch` in `src/lib/router/search/billing.ts`),
// and keeps its query string when the payment sheet opens and closes.

/**
 * Opens an issued invoice of the facility that takes payments; returns its
 * path. Issued refunds take a credit note instead, and fixtures can list one
 * first.
 */
async function openIssuedInvoice(page: Page, facilityId: string) {
  const response = await page.request.get(
    `${getApiUrl()}/api/v1/facility/${facilityId}/invoice/`,
    { headers: getApiHeaders(), params: { status: "issued", limit: 100 } },
  );
  expect(response.ok(), await response.text()).toBe(true);
  const { results } = (await response.json()) as {
    results: { id: string; is_refund: boolean }[];
  };
  const invoice = results.find(({ is_refund }) => !is_refund);
  expect(invoice, "The facility must have an issued invoice").toBeDefined();
  const invoicePath = `/facility/${facilityId}/billing/invoices/${invoice!.id}`;
  await page.goto(invoicePath);
  return invoicePath;
}

test.describe("Invoice page search params", () => {
  let facilityId: string;

  test.beforeAll(() => {
    facilityId = getFacilityId();
  });

  const sourcePath = () => `/facility/${facilityId}/billing/invoices`;

  test("links back to the page in sourceUrl", async ({ page }) => {
    const invoicePath = await openIssuedInvoice(page, facilityId);

    await page.goto(
      `${invoicePath}?${new URLSearchParams({ sourceUrl: sourcePath() })}`,
    );
    await page
      .getByRole("alert")
      .getByRole("button", { name: /^back to/i })
      .click();

    await expect(page).toHaveURL(new RegExp(`${sourcePath()}$`));
  });

  test("offers no way back to a source URL on another origin", async ({
    page,
  }) => {
    const invoicePath = await openIssuedInvoice(page, facilityId);

    await page.goto(
      `${invoicePath}?${new URLSearchParams({ sourceUrl: "https://example.com/" })}`,
    );

    // The schema reads the other origin as no source URL.
    await expect(
      page.getByRole("button", { name: /^record payment/i }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: /^back to/i })).toHaveCount(
      0,
    );
  });

  test("keeps sourceUrl when the payment sheet opens and closes", async ({
    page,
  }) => {
    const invoicePath = await openIssuedInvoice(page, facilityId);
    const sourceUrlParam = new URLSearchParams({
      sourceUrl: sourcePath(),
    }).toString();
    await page.goto(`${invoicePath}?${sourceUrlParam}`);

    await test.step("Open the payment sheet", async () => {
      await page.getByRole("button", { name: /^record payment/i }).click();
      await expect(
        page.getByRole("heading", { name: "Collect Payment" }),
      ).toBeVisible();
      await expect(page).toHaveURL(`${invoicePath}/pay?${sourceUrlParam}`);
    });

    await test.step("Close the payment sheet", async () => {
      await page
        .getByRole("dialog")
        .getByRole("button", { name: /close/i })
        .click();
      await expect(
        page.getByRole("heading", { name: "Collect Payment" }),
      ).toBeHidden();
      await expect(page).toHaveURL(`${invoicePath}?${sourceUrlParam}`);
    });
  });
});
