import { expect, test, type Page } from "@playwright/test";
import path from "node:path";

import {
  FACILITY_ID,
  ids,
  paymentStates,
  paymentUrl,
  users,
  type PaymentState,
} from "../fixtures/payment-detail/payments";

/**
 * The payment detail page, on its own: the spec answers the payment's
 * retrieve and cancel calls from `paymentStates`, and the pages it links to
 * are stubs whose heading names the path.
 */

const BASE = "/__payment-detail-test/";
const assets = new Map<
  string,
  { body: string | Buffer; contentType: string }
>();

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };

test.use({ viewport: DESKTOP });
test.describe.configure({ mode: "default" });

test.beforeAll(async () => {
  const { build } = await import("vite");
  const { default: react } = await import("@vitejs/plugin-react");
  const { default: tailwindcss } = await import("@tailwindcss/vite");
  const result = await build({
    configFile: false,
    root: path.resolve("tests/fixtures/payment-detail"),
    base: BASE,
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        "payment-detail-page": path.resolve(
          "src/pages/Facility/billing/paymentReconciliation/PaymentReconciliationShow.tsx",
        ),
        "@careConfig": path.resolve("care.config.ts"),
        "@": path.resolve("src"),
      },
    },
    logLevel: "error",
    build: { write: false, target: "esnext" },
  });
  for (const bundle of Array.isArray(result) ? result : [result]) {
    if (!("output" in bundle))
      throw new Error("Expected an in-memory Vite build");
    for (const file of bundle.output) {
      const name = file.fileName;
      assets.set(`${BASE}${name}`, {
        body: file.type === "chunk" ? file.code : Buffer.from(file.source),
        contentType: name.endsWith(".html")
          ? "text/html"
          : name.endsWith(".css")
            ? "text/css"
            : name.endsWith(".woff2")
              ? "font/woff2"
              : "application/javascript",
      });
    }
  }
});

/**
 * The payment list, in order: every state, then more payments, so the list
 * has two pages (14 a page).
 */
const listed = [
  ...Object.values(paymentStates),
  ...Array.from({ length: 4 }, (_, n) => ({
    ...paymentStates.balanced,
    id: `1f0c2b3a-4d5e-4f60-8a7b-9c0d1e2f3b${String(n).padStart(2, "0")}`,
  })),
];

const LIST_API = /\/api\/v1\/facility\/[^/]+\/payment_reconciliation\/$/;
const PAYMENT_API =
  /\/api\/v1\/facility\/[^/]+\/payment_reconciliation\/([^/]+)\/(cancel_payment_reconciliation\/)?$/;

/**
 * Serves the fixture at the payments' URLs and answers their API. `hold()`
 * keeps retrieves waiting until the function it returns runs, to show the
 * loading state.
 */
async function serve(page: Page) {
  const payments = new Map<string, Record<string, unknown>>(
    listed.map((payment) => [payment.id, structuredClone(payment)]),
  );
  let held: Promise<void> | undefined;
  const listRequests: URLSearchParams[] = [];

  await page.route("**/*", async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    if (LIST_API.test(pathname)) {
      const params = new URL(request.url()).searchParams;
      listRequests.push(params);
      const offset = Number(params.get("offset") ?? 0);
      const limit = Number(params.get("limit") ?? listed.length);
      return route.fulfill({
        json: {
          count: listed.length,
          results: [...payments.values()].slice(offset, offset + limit),
        },
      });
    }
    const api = pathname.match(PAYMENT_API);
    if (api) {
      const payment = payments.get(api[1]);
      if (!payment) {
        return route.fulfill({ status: 404, json: { detail: "Not found." } });
      }
      if (api[2] && request.method() === "POST") {
        Object.assign(payment, {
          status: request.postDataJSON().reason,
          updated_by: users.vikram,
          modified_date: new Date().toISOString(),
        });
        return route.fulfill({ json: payment });
      }
      await held;
      return route.fulfill({ json: payment });
    }
    const asset =
      assets.get(pathname) ??
      (request.resourceType() === "document" &&
      pathname.startsWith(`/facility/${FACILITY_ID}/`)
        ? assets.get(`${BASE}index.html`)
        : undefined);
    if (!asset) return route.fulfill({ status: 404, body: "" });
    return route.fulfill(asset);
  });

  return {
    /** The payment list requests so far, by their query. */
    listRequests,
    hold() {
      let release!: () => void;
      held = new Promise<void>((resolve) => (release = resolve));
      return release;
    },
  };
}

/** Sums every layout shift since the page loaded, or since `resetShifts`. */
function observeShifts(page: Page) {
  return page.addInitScript(() => {
    const w = window as unknown as {
      __cls: number;
      __shifts: PerformanceObserver;
    };
    w.__cls = 0;
    w.__shifts = new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as unknown as { value: number }[])
        w.__cls += entry.value;
    });
    w.__shifts.observe({ type: "layout-shift", buffered: true });
  });
}
const shifts = (page: Page) =>
  page.evaluate(async () => {
    const w = window as unknown as {
      __cls: number;
      __shifts: PerformanceObserver;
    };
    await document.fonts.ready;
    // A shift is reported after the frame that caused it.
    for (let frame = 0; frame < 2; frame++)
      await new Promise(requestAnimationFrame);
    for (const entry of w.__shifts.takeRecords() as unknown as {
      value: number;
    }[])
      w.__cls += entry.value;
    return w.__cls;
  });
const resetShifts = (page: Page) =>
  page.evaluate(() => ((window as unknown as { __cls: number }).__cls = 0));

/** The boxes of the cards, sections and detail rows, rounded to the pixel. */
const boxes = (page: Page) =>
  page.evaluate(() => {
    const box = (el: Element) => {
      const r = el.getBoundingClientRect();
      return [r.x, r.y, r.width, r.height].map(Math.round);
    };
    const all = (selector: string) =>
      [...document.querySelectorAll(selector)].map(box);
    return {
      cards: all("[data-slot=card]"),
      sections: all("section"),
      rows: all("dl > div"),
    };
  });

const loaded = (page: Page) =>
  expect(page.getByRole("heading", { level: 1 })).toBeVisible();

async function open(page: Page, state: PaymentState) {
  await page.goto(paymentUrl(state));
  await loaded(page);
}

const moreActions = (page: Page) =>
  page.getByRole("button", { name: "More Actions" });
const printReceipt = (page: Page) =>
  page.getByRole("link", { name: /^Print Receipt/ });
const invoiceOptions = (page: Page) =>
  page.getByRole("button", { name: "Invoice options" });
// The receipt's own buttons; the ▾ menu's items are menu items.
const receiptViewInvoice = (page: Page) =>
  page.getByRole("link", { name: "View Invoice", exact: true });
const receiptPrintInvoice = (page: Page) =>
  page.getByRole("link", { name: "Print Invoice", exact: true });
const paidBy = (page: Page) =>
  page.getByRole("link", { name: /^Lakshmi Narayanan/ });

for (const viewport of [PHONE, DESKTOP]) {
  test.describe(`at ${viewport.width}px`, () => {
    test.use({ viewport });

    test("the loading state reserves the loaded page's boxes", async ({
      page,
    }) => {
      const { hold } = await serve(page);
      const release = hold();
      await page.goto(paymentUrl("balanced"));
      await expect(page.locator("[data-slot=skeleton]").first()).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const loading = await boxes(page);
      release();
      await loaded(page);
      expect(await boxes(page)).toEqual(loading);
    });

    for (const state of Object.keys(paymentStates) as PaymentState[]) {
      test(`loads the ${state} payment without a layout shift`, async ({
        page,
      }) => {
        const { hold } = await serve(page);
        await observeShifts(page);
        const release = hold();
        await page.goto(paymentUrl(state));
        await expect(
          page.locator("[data-slot=skeleton]").first(),
        ).toBeVisible();
        release();
        await loaded(page);
        expect(await shifts(page)).toBe(0);
      });
    }
  });
}

test("Tab follows the visual order, with a focus ring on each stop", async ({
  page,
}) => {
  await serve(page);
  await open(page, "balanced");
  const stops = [
    page.getByRole("link", { name: "Back to Payments" }),
    // The payment ID's copy button, on the header's date line.
    page.getByRole("button", { name: "Copy payment ID" }),
    printReceipt(page),
    invoiceOptions(page),
    moreActions(page),
    receiptViewInvoice(page),
    receiptPrintInvoice(page),
    paidBy(page),
  ];
  for (const stop of stops) {
    await page.keyboard.press("Tab");
    await expect(stop).toBeFocused();
    // Buttons draw the ring as an outline; the paid-by card as a box shadow.
    expect(
      await stop.evaluate((el) => {
        const style = getComputedStyle(el);
        return style.outlineStyle !== "none" || style.boxShadow !== "none";
      }),
    ).toBe(true);
  }
});

test("the menu, both dialogs and their shortcuts open and close by keyboard without a shift", async ({
  page,
}) => {
  await serve(page);
  await observeShifts(page);
  await open(page, "balanced");
  await resetShifts(page);

  await moreActions(page).focus();
  await page.keyboard.press("Enter");
  const cancelItem = page.getByRole("menuitem", { name: /Mark as Cancelled/ });
  await expect(cancelItem).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(
    page.getByRole("menuitem", { name: /Mark as entered in error/ }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toBeHidden();
  await expect(moreActions(page)).toBeFocused();

  for (const [item, title] of [
    [/Mark as Cancelled/, "Confirm Cancel Payment"],
    [/Mark as entered in error/, "Confirm Mark as Entered in Error"],
  ] as const) {
    await test.step(`open and close "${title}" from the menu`, async () => {
      await page.keyboard.press("Enter");
      await page.getByRole("menuitem", { name: item }).focus();
      await page.keyboard.press("Enter");
      const dialog = page.getByRole("alertdialog", { name: title });
      await expect(dialog.getByRole("textbox")).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await expect(moreActions(page)).toBeFocused();
    });
  }

  // With the menu closed, C and E open the same dialogs, which also return
  // focus to the ⋯ button.
  for (const [shortcut, title] of [
    ["c", "Confirm Cancel Payment"],
    ["e", "Confirm Mark as Entered in Error"],
  ] as const) {
    await test.step(`open and close "${title}" with ${shortcut.toUpperCase()}`, async () => {
      await page.keyboard.press(shortcut);
      const dialog = page.getByRole("alertdialog", { name: title });
      await expect(dialog.getByRole("textbox")).toBeFocused();
      await page.keyboard.press("Escape");
      // Shortcuts wait while an overlay is mounted, a closing one included.
      await expect(dialog).toHaveCount(0);
      await expect(moreActions(page)).toBeFocused();
    });
  }

  expect(await shifts(page)).toBe(0);
});

for (const [shortcut, title, confirmation, status, strip] of [
  [
    "c",
    "Confirm Cancel Payment",
    "Cancel Payment",
    "Cancelled",
    "Payment Cancelled",
  ],
  [
    "e",
    "Confirm Mark as Entered in Error",
    "Mark as Error",
    "Entered in Error",
    "Payment entered in error",
  ],
] as const) {
  test(`${shortcut.toUpperCase()} opens "${title}" with the menu closed, and submitting it updates the page in place`, async ({
    page,
  }) => {
    await serve(page);
    await open(page, "balanced");

    await page.keyboard.press(shortcut);
    const dialog = page.getByRole("alertdialog", { name: title });
    await expect(dialog.getByRole("textbox")).toBeFocused();
    await page.keyboard.type(confirmation);
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await expect(dialog.getByRole("button", { name: "Proceed" })).toBeFocused();
    await page.keyboard.press("Enter");

    await expect(page.getByRole("alert")).toContainText(strip);
    await expect(
      page.locator("[data-slot=badge]", { hasText: status }),
    ).toBeVisible();
    const timeline = page.getByRole("region", { name: "Payment Timeline" });
    await expect(timeline.getByText(status, { exact: true })).toBeVisible();
    await expect(timeline.getByText(/^Vikram Nair ·/)).toBeVisible();
    await expect(moreActions(page)).toHaveCount(0);
    // Its trigger is gone: focus goes to the next action in the row.
    await expect(printReceipt(page)).toBeFocused();
  });
}

test("a void payment has no ⋯ menu, and C and E do nothing", async ({
  page,
}) => {
  await serve(page);
  await open(page, "cancelled");
  await expect(printReceipt(page)).toBeVisible();
  await expect(moreActions(page)).toHaveCount(0);
  await page.keyboard.press("c");
  await page.keyboard.press("e");
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
});

test("the copy button copies the full payment ID", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await serve(page);
  await open(page, "balanced");
  await page.getByRole("button", { name: "Copy payment ID" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Copied to clipboard!")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    paymentStates.balanced.id,
  );
});

test("each link and shortcut opens its page", async ({ page }) => {
  await serve(page);
  const paymentPath = paymentUrl("balanced");
  const invoicePath = `/facility/${FACILITY_ID}/billing/invoices/${ids.invoice}`;
  const accountPath = `/facility/${FACILITY_ID}/billing/account/${ids.account}`;
  // Each stub page's heading is its route's path.
  const targets = [
    [
      page.getByRole("link", { name: "Back to Payments" }),
      "Shift+ArrowLeft",
      `/facility/${FACILITY_ID}/billing/payments`,
      "/facility/$facilityId/billing/payments",
    ],
    [
      receiptViewInvoice(page),
      "v",
      invoicePath,
      "/facility/$facilityId/billing/invoices/$invoiceId",
    ],
    [
      receiptPrintInvoice(page),
      null,
      `/facility/${FACILITY_ID}/billing/invoice/${ids.invoice}/print`,
      "/facility/$facilityId/billing/invoice/$invoiceId/print",
    ],
    [
      printReceipt(page),
      "p",
      `${paymentPath}/print`,
      "/facility/$facilityId/billing/payments/$paymentReconciliationId/print",
    ],
    [
      paidBy(page),
      "a",
      accountPath,
      "/facility/$facilityId/billing/account/$accountId",
    ],
  ] as const;

  for (const [link, shortcut, target, route] of targets) {
    for (const how of shortcut ? ["Enter", shortcut] : ["Enter"]) {
      await test.step(`${how} opens ${route}`, async () => {
        await open(page, "balanced");
        if (how === "Enter") await link.focus();
        await page.keyboard.press(how);
        await expect(
          page.getByRole("heading", { level: 1, name: route, exact: true }),
        ).toBeVisible();
        expect(new URL(page.url()).pathname).toBe(target);
      });
    }
  }
});

test("Print receipt's arrow opens the invoice's actions by keyboard", async ({
  page,
}) => {
  await serve(page);
  for (const [item, target, route] of [
    [
      /^View Invoice/,
      `/facility/${FACILITY_ID}/billing/invoices/${ids.invoice}`,
      "/facility/$facilityId/billing/invoices/$invoiceId",
    ],
    [
      /^Print Invoice/,
      `/facility/${FACILITY_ID}/billing/invoice/${ids.invoice}/print`,
      "/facility/$facilityId/billing/invoice/$invoiceId/print",
    ],
  ] as const) {
    await test.step(`${item.source} opens ${route}`, async () => {
      await open(page, "balanced");
      await invoiceOptions(page).focus();
      await page.keyboard.press("Enter");
      await expect(
        page.getByRole("menuitem", { name: /^View Invoice/ }),
      ).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(invoiceOptions(page)).toBeFocused();

      await page.keyboard.press("Enter");
      await page.getByRole("menuitem", { name: item }).focus();
      await page.keyboard.press("Enter");
      await expect(
        page.getByRole("heading", { level: 1, name: route, exact: true }),
      ).toBeVisible();
      expect(new URL(page.url()).pathname).toBe(target);
    });
  }
});

test("a payment without an invoice prints its receipt without an arrow", async ({
  page,
}) => {
  await serve(page);
  await open(page, "advance");
  await expect(printReceipt(page)).toBeVisible();
  await expect(invoiceOptions(page)).toHaveCount(0);
});

test("every state shows all the data its payment has", async ({ page }) => {
  await serve(page);
  // Each state's facts, as the page should label and show them.
  const shown: Partial<Record<PaymentState, (string | RegExp)[]>> = {
    balanced: ["TXN-88213409", "Billing counter 2"],
    cash: ["Amount Tendered", "₹2,000.00", "Change Returned", "₹500.00"],
    credit_note: ["Amount Tendered", "₹800.00", "Change Returned"],
    note: ["AUTH-552190", "Approved", paymentStates.note.note],
    transfer: [
      "From Account",
      "To Account",
      paymentStates.transfer.note,
      "Amount Tendered",
      "₹1,000.00",
    ],
    incoming_transfer: [
      "From Account",
      "To Account",
      paymentStates.incoming_transfer.note,
      "Amount Tendered",
      "₹11,111.00",
      "Change Returned",
      "₹0.00",
    ],
    edited: [/Vikram Nair/, /Asha Rao/],
    no_patient: ["OP account December 2026"],
  };
  for (const [state, texts] of Object.entries(shown)) {
    await test.step(`the ${state} payment shows its data`, async () => {
      await open(page, state as PaymentState);
      for (const text of texts)
        await expect(
          page.getByText(text, { exact: typeof text === "string" }).first(),
          `${state}: ${text}`,
        ).toBeVisible();
    });
  }
  // Without a patient, the account itself still links, by click and by A.
  const accountPath = `/facility/${FACILITY_ID}/billing/account/${ids.account}`;
  await expect(
    page.getByRole("link", { name: /^OP account December 2026/ }),
  ).toHaveAttribute("href", accountPath);
  await page.keyboard.press("a");
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "/facility/$facilityId/billing/account/$accountId",
      exact: true,
    }),
  ).toBeVisible();
});

test.describe("previous / next payment", () => {
  const listPath = `/facility/${FACILITY_ID}/billing/payments`;
  const listHeading = (page: Page) =>
    page.getByRole("heading", {
      level: 1,
      name: "/facility/$facilityId/billing/payments",
      exact: true,
    });
  const previous = (page: Page) =>
    page.getByRole("button", { name: "Previous Payment" });
  const next = (page: Page) =>
    page.getByRole("button", { name: "Next Payment" });

  /** Opens the list, then its `n`th payment (from 1) by its link. */
  async function openFromList(page: Page, n: number, search = "") {
    await page.goto(`${listPath}${search}`);
    await page.getByRole("link", { name: listed[n - 1].id }).click();
    await expect(page).toHaveURL(paymentUrlOf(listed[n - 1].id));
    await loaded(page);
  }
  const paymentUrlOf = (id: string) => new RegExp(`/billing/payments/${id}$`);

  test("a payment opened directly has none", async ({ page }) => {
    await serve(page);
    await open(page, "balanced");
    await expect(next(page)).toHaveCount(0);
    await expect(previous(page)).toHaveCount(0);
  });

  test("steps through the list's cached page, and Back still goes to the list", async ({
    page,
  }) => {
    const { listRequests } = await serve(page);
    await openFromList(page, 2);
    await expect(page.getByText("2 of 16", { exact: true })).toBeVisible();
    // The list's page was cached: no request of its own.
    expect(listRequests).toHaveLength(1);

    await page.keyboard.press("j");
    await expect(page).toHaveURL(paymentUrlOf(listed[2].id));
    await expect(page.getByText("3 of 16", { exact: true })).toBeVisible();

    await previous(page).click();
    await expect(page).toHaveURL(paymentUrlOf(listed[1].id));
    await expect(page.getByText("2 of 16", { exact: true })).toBeVisible();
    await page.keyboard.press("k");
    await expect(page.getByText("1 of 16", { exact: true })).toBeVisible();
    await expect(previous(page)).toBeDisabled();
    expect(listRequests).toHaveLength(1);

    // The steps replaced the entry: one Back is the list again.
    await page.getByRole("link", { name: "Back to Payments" }).click();
    await expect(listHeading(page)).toBeVisible();
    expect(new URL(page.url()).pathname).toBe(listPath);
  });

  test("crosses to the next page and back, fetching each page once", async ({
    page,
  }) => {
    const { listRequests } = await serve(page);
    await openFromList(page, 14);
    await expect(page.getByText("14 of 16", { exact: true })).toBeVisible();

    await next(page).click();
    await expect(page).toHaveURL(paymentUrlOf(listed[14].id));
    await expect(page.getByText("15 of 16", { exact: true })).toBeVisible();
    expect(listRequests.map((params) => params.get("offset"))).toEqual([
      "0",
      "14",
    ]);

    await page.keyboard.press("j");
    await expect(page.getByText("16 of 16", { exact: true })).toBeVisible();
    await expect(next(page)).toBeDisabled();

    // The engine ignores a repeat of a key within 300ms: then the button.
    await page.keyboard.press("k");
    await expect(page.getByText("15 of 16", { exact: true })).toBeVisible();
    await previous(page).click();
    await expect(page.getByText("14 of 16", { exact: true })).toBeVisible();
    expect(listRequests).toHaveLength(2);
  });

  test("keeps the list's page and search", async ({ page }) => {
    const { listRequests } = await serve(page);
    await openFromList(page, 15, "?page=2&status=active");
    await expect(page.getByText("15 of 16", { exact: true })).toBeVisible();
    await page.keyboard.press("k");
    await expect(page.getByText("14 of 16", { exact: true })).toBeVisible();
    // Page 1 of the same search.
    const last = listRequests.at(-1)!;
    expect(last.get("offset")).toBe("0");
    expect(last.get("status")).toBe("active");

    await page.getByRole("link", { name: "Back to Payments" }).click();
    await expect(listHeading(page)).toBeVisible();
    expect(new URL(page.url()).search).toBe("?page=2&status=active");
  });

  const openTooltip = (page: Page) =>
    page.locator('[data-slot="tooltip-content"][data-open]');

  test("the tooltips show K and J, and the keys work while one is open", async ({
    page,
  }) => {
    await serve(page);
    await openFromList(page, 2);
    await previous(page).hover();
    await expect(openTooltip(page)).toContainText(/Previous Payment\s*K/);
    await next(page).hover();
    await expect(openTooltip(page)).toContainText(/Next Payment\s*J/);
    await page.keyboard.press("j");
    await expect(page.getByText("3 of 16", { exact: true })).toBeVisible();
  });

  test("J and K do nothing while a dialog or menu is open", async ({
    page,
  }) => {
    await serve(page);
    await openFromList(page, 2);
    const second = paymentUrlOf(listed[1].id);
    // The router changes the URL as the key is handled: a step would show.
    await page.keyboard.press("c");
    await expect(page.getByRole("alertdialog")).toBeVisible();
    await page.keyboard.press("j");
    await page.keyboard.press("k");
    await expect(page).toHaveURL(second);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("alertdialog")).toBeHidden();

    for (const name of ["More Actions", "Invoice options"]) {
      await page.getByRole("button", { name }).click();
      await expect(page.getByRole("menu")).toBeVisible();
      await page.keyboard.press("j");
      await expect(page).toHaveURL(second);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("menu")).toBeHidden();
    }
  });

  test("takes no room of its own: the page is laid out as without it", async ({
    page,
  }) => {
    await serve(page);
    // The list's 2nd payment, opened directly.
    await open(page, "issued");
    const without = await boxes(page);
    await openFromList(page, 2);
    await expect(next(page)).toBeVisible();
    expect(await boxes(page)).toEqual(without);
  });
});
