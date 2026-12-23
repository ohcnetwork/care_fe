import {
  expect,
  type Frame,
  type Locator,
  type Page,
  type Request,
} from "@playwright/test";

/**
 * Locators and steps for the account page
 * (`/facility/<id>/billing/account/<id>`) and the account list, used by the
 * account specs (`tests/facility/billing/account*.spec.ts`). For seeding
 * accounts, charge items, invoices and payments see `tests/helper/billing.ts`.
 */

/** A date as the account page and list show it, e.g. "5 Dec 2026". */
export function accountDate(date: Date | string = new Date()): string {
  return new Date(date).toLocaleDateString("en-IN", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/**
 * The grey summary block of the account page: the name, Status, Start date,
 * End date and Tags, the totals, Rebalance and the Billing Status stepper.
 */
export function accountSummary(page: Page): Locator {
  return page
    .locator("div")
    .filter({ has: page.getByText("Amount Due", { exact: true }) })
    .filter({ has: page.getByText("Start date", { exact: true }) })
    .last();
}

/**
 * The value under a label of the account summary: "Account" (the name),
 * "Status" (the badge), "Start date", "End date" or "Tags".
 */
export function accountField(
  page: Page,
  label: "Account" | "Status" | "Start date" | "End date" | "Tags",
): Locator {
  return accountSummary(page)
    .getByText(label, { exact: true })
    .locator("xpath=following-sibling::*[1]");
}

/**
 * A total of the account page: "Amount Due", "Total Paid", "Billed (Gross)"
 * or "Total Billable", with its amount and caption.
 */
export function accountTotal(
  page: Page,
  label: "Amount Due" | "Total Paid" | "Billed (Gross)" | "Total Billable",
): Locator {
  return accountSummary(page)
    .locator("div")
    .filter({ has: page.getByText(label, { exact: true }) })
    .filter({ has: page.locator('[data-slot="monetary-value"]') })
    .last();
}

/** The amount of a total of the account page, e.g. "₹300.00". */
export function accountTotalAmount(
  page: Page,
  label: Parameters<typeof accountTotal>[1],
): Locator {
  return accountTotal(page, label).locator('[data-slot="monetary-value"]');
}

/** Lets the page run the effects and batched updates of its last render. */
async function settleRender(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => setTimeout(resolve, 0)),
      ),
  );
}

/**
 * Opens `url`, waits for `ready` (content that shows once the page's forms
 * have mounted), then for the extension schemas if the page fetched them.
 *
 * The account sheet (and other forms that take extensions) resets when the
 * schemas arrive, losing what was typed. The app fetches them when such a
 * form first mounts, unless they are still in its persisted query cache, so
 * this waits for the request only when there was one.
 */
export async function gotoWithFormsReady(
  page: Page,
  url: string,
  ready: () => Promise<void>,
): Promise<void> {
  const fetches: Request[] = [];
  let arrived = false;
  const commit = (frame: Frame) => {
    if (frame === page.mainFrame()) arrived = true;
  };
  // Only the destination page's requests: one that the previous page made is
  // cut off by the navigation and can't reset a form.
  const track = (request: Request) => {
    if (arrived && new URL(request.url()).pathname === "/api/v1/extensions/") {
      fetches.push(request);
    }
  };
  page.on("framenavigated", commit);
  page.on("request", track);
  try {
    await page.goto(url);
    await ready();
    await settleRender(page);
    for (const request of fetches) {
      const response = await request.response();
      if (!response) {
        // The app cancels the request when its form unmounts, and requests
        // the schemas again (tracked here too) when a form mounts. Any other
        // failure leaves the page without them.
        expect(request.failure()?.errorText, "extension schemas").toBe(
          "net::ERR_ABORTED",
        );
        continue;
      }
      expect(response.ok(), "extension schemas").toBe(true);
      // The response resolves with the headers; the form resets once the
      // body is in.
      await response.finished();
    }
    if (fetches.length) await settleRender(page);
  } finally {
    page.off("request", track);
    page.off("framenavigated", commit);
  }
}

/**
 * Opens an account page (it opens on the Invoices tab) and waits until it
 * shows the account's name and its forms are ready.
 */
export async function openAccountPage(
  page: Page,
  facilityId: string,
  account: { id: string; name: string },
): Promise<void> {
  await gotoWithFormsReady(
    page,
    `/facility/${facilityId}/billing/account/${account.id}`,
    () => expect(accountField(page, "Account")).toHaveText(account.name),
  );
}

/** The steps of the Billing Status stepper, by the label in their title. */
export type BillingStep = "Open" | "Care Completed" | "Billing" | "Closed";

export const BILLING_STEPS: BillingStep[] = [
  "Open",
  "Care Completed",
  "Billing",
  "Closed",
];

/**
 * A step of the Billing Status stepper. The steps show their label only when
 * current or next, so they are found by their `title`.
 */
export function billingStep(page: Page, step: BillingStep): Locator {
  return page.getByRole("button").and(page.getByTitle(step, { exact: true }));
}

/** The account page's more-options (⋮) menu trigger, which has no label. */
export function accountMoreOptions(page: Page): Locator {
  return page.locator(
    "[data-slot='dropdown-menu-trigger']:has(svg.lucide-ellipsis-vertical)",
  );
}

/**
 * The header actions that only an Active account with an open billing
 * status offers.
 */
export function accountBillingActions(page: Page) {
  return {
    settleClose: page.getByRole("button", { name: /^Settle & Close/ }),
    createInvoice: page.getByRole("link", { name: /^Create Invoice/ }),
    advanceReceipt: page.getByRole("button", { name: /^Advance\/Receipt/ }),
  };
}

/** The **Edit** button of the account page (its name ends with its key). */
export function accountEditButton(page: Page): Locator {
  return page.getByRole("button", { name: /^Edit(?:\s|$)/ });
}

/** The **Close Account** dialog of Settle & Close. */
export function closeAccountDialog(page: Page): Locator {
  return page.getByRole("dialog", { name: "Close Account", exact: true });
}

/** The row of an account in an account list (by its name). */
export function accountListRow(page: Page, name: string): Locator {
  return page.getByRole("row").filter({ hasText: name });
}

/**
 * Opens the facility's account list filtered to one patient (as the patient
 * search box leaves it) and to an account status.
 */
export async function openAccountListForPatient(
  page: Page,
  facilityId: string,
  patient: { id: string; name: string },
  status: "active" | "inactive" | "on_hold" | "entered_in_error" = "active",
): Promise<void> {
  const params = new URLSearchParams({
    status,
    patient_filter: patient.id,
    patient_name: patient.name,
  });
  await page.goto(`/facility/${facilityId}/billing/account?${params}`);
  await expect(
    page.locator('[data-slot="patient-search-applied"]'),
  ).toContainText(patient.name);
}
