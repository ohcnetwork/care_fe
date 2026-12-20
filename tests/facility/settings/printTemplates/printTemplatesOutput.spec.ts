import { expect, test, type Page } from "@playwright/test";
import { seedPatientAccount } from "tests/helper/chargeItems";
import { navigateInApp } from "tests/helper/history";
import { printCalls, stubWindowPrint } from "tests/helper/printPdf";
import { getFacilityId } from "tests/support/facilityId";

import type { PrintTemplate } from "@/types/facility/printTemplate";

test.use({ storageState: "tests/.auth/user.json" });

// The facility's print templates decide how its documents print. The tests
// answer the facility request with their own templates (the rest of the
// facility and every other request are real), so the shared facility's
// settings never change.

/** PDF points per millimetre. */
const PT_PER_MM = 72 / 25.4;
/** Page sizes in PDF points, portrait. */
const PAPER = {
  A4: { width: 595.28, height: 841.89 },
  A5: { width: 419.53, height: 595.28 },
  Letter: { width: 612, height: 792 },
};

async function useFacilityPrintTemplates(
  page: Page,
  facilityId: string,
  printTemplates: PrintTemplate[],
) {
  await page.route(
    (url) => url.pathname === `/api/v1/facility/${facilityId}/`,
    async (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      // A page that navigates away (Auto Print goes back to the overview) or
      // closes at the end of the test disposes of the response while this
      // handler still reads it. Such a request has no one left to answer.
      try {
        const response = await route.fetch();
        const facility = await response.json();
        await route.fulfill({
          response,
          json: { ...facility, print_templates: printTemplates },
        });
      } catch (error) {
        if (page.isClosed()) return;
        // Let the request through unchanged, so a real failure still shows
        // up as a wrong template, not as a hung page.
        await route.fallback().catch(() => {});
        console.warn("Facility route handler failed:", error);
      }
    },
  );
}

/** The hidden frame that holds the PDF the print preview prints. */
function printDocument(page: Page, title: string) {
  return page.locator(`iframe[title="${title}"]`);
}

interface PrintedLayout {
  /** Size of the first page, in points (its MediaBox). */
  width: number;
  height: number;
  /** The leftmost text on the first page, in points from the left edge. */
  textLeft: number;
}

/** Reads the page size and the left text edge of the printed PDF. */
async function readPrintedLayout(
  page: Page,
  title: string,
): Promise<PrintedLayout> {
  const bytes = await printDocument(page, title).evaluate(async (frame) =>
    Array.from(
      new Uint8Array(
        await (await fetch((frame as HTMLIFrameElement).src)).arrayBuffer(),
      ),
    ),
  );
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(bytes) }).promise;
  const first = await pdf.getPage(1);
  const [x0, y0, x1, y1] = first.view;
  const content = await first.getTextContent();
  const lefts = content.items
    .filter((item) => "str" in item && item.str.trim())
    .map((item) => ("transform" in item ? item.transform[4] : Infinity));
  return { width: x1 - x0, height: y1 - y0, textLeft: Math.min(...lefts) };
}

function expectPaper(
  layout: PrintedLayout,
  paper: { width: number; height: number },
) {
  expect(layout.width).toBeCloseTo(paper.width, 0);
  expect(layout.height).toBeCloseTo(paper.height, 0);
}

/** The left margin, from the leftmost text, in mm. */
function leftMarginMm(layout: PrintedLayout) {
  return layout.textLeft / PT_PER_MM;
}

async function waitForPreview(page: Page, title: string) {
  await expect(page.getByRole("button", { name: /^Print/ })).toBeEnabled();
  await expect(printDocument(page, title)).toBeAttached();
}

/**
 * Headless Chromium has no PDF viewer, so the hidden print frame never fires
 * `load`; fire it as a desktop browser does once the PDF is ready.
 */
async function loadPrintFrame(page: Page, title: string) {
  await printDocument(page, title).dispatchEvent("load");
}

test.describe("Print template output", () => {
  let facilityId: string;

  test.beforeEach(() => {
    facilityId = getFacilityId();
  });

  test.afterEach(async ({ page }) => {
    // Stop the facility handlers before the page closes, so none of them
    // runs against a torn-down page.
    await page.unrouteAll({ behavior: "ignoreErrors" });
  });

  test("a document prints with its own template while others use the default", async ({
    page,
  }) => {
    const { account } = await seedPatientAccount(facilityId, "Print Output");
    await useFacilityPrintTemplates(page, facilityId, [
      {
        slug: "default",
        page: {
          size: "Letter",
          orientation: "portrait",
          margin: { top: 30, right: 30, bottom: 30, left: 30 },
        },
      },
      {
        slug: "appointments_list",
        page: { size: "A5", orientation: "landscape" },
      },
    ]);
    await stubWindowPrint(page);

    await test.step("Appointments List prints on its own A5 landscape page", async () => {
      await page.goto(`/facility/${facilityId}/appointments/print`);
      await waitForPreview(page, "Appointments");
      const layout = await readPrintedLayout(page, "Appointments");
      expectPaper(layout, { width: PAPER.A5.height, height: PAPER.A5.width });
      // Its template sets no margins, so they are 10 mm.
      expect(leftMarginMm(layout)).toBeGreaterThanOrEqual(9.5);
      expect(leftMarginMm(layout)).toBeLessThan(12);
    });

    await test.step("Without Auto Print, a loaded preview waits for Print", async () => {
      await loadPrintFrame(page, "Appointments");
      expect(await printCalls(page)).toHaveLength(0);
      await page.getByRole("button", { name: /^Print/ }).click();
      await expect
        .poll(() => printCalls(page))
        .toEqual([{ target: "iframe", title: "Appointments" }]);
    });

    await test.step("Charge Items has no template, so it prints with the default", async () => {
      await page.goto(
        `/facility/${facilityId}/billing/account/${account.id}/charge_items/print`,
      );
      await waitForPreview(page, "Charge Items");
      const layout = await readPrintedLayout(page, "Charge Items");
      expectPaper(layout, PAPER.Letter);
      expect(leftMarginMm(layout)).toBeGreaterThanOrEqual(29.5);
      expect(leftMarginMm(layout)).toBeLessThan(32);
    });
  });

  test("an unreachable logo is left out, and Auto Print opens the print dialog and goes back", async ({
    page,
  }) => {
    const logoUrl = "https://print-assets.e2e.test/logo.png";
    await useFacilityPrintTemplates(page, facilityId, [
      {
        slug: "default",
        branding: { logo: { url: logoUrl, alignment: "left" } },
        print_setup: { auto_print: true },
      },
    ]);
    await page.route(logoUrl, (route) => route.abort());
    await stubWindowPrint(page);

    await page.goto(`/facility/${facilityId}/overview`);
    await expect(page).toHaveURL(`/facility/${facilityId}/overview`);
    await navigateInApp(page, `/facility/${facilityId}/appointments/print`);

    await test.step("The preview says the logo was left out and still prints", async () => {
      await waitForPreview(page, "Appointments");
      await expect(
        page.getByText("Some images were left out", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText(
          "Couldn't load the Logo for this document. The image's host may not allow CARE to use it. Ask an administrator to check the facility's print template.",
        ),
      ).toBeVisible();
      expectPaper(await readPrintedLayout(page, "Appointments"), PAPER.A4);
      expect(await printCalls(page)).toHaveLength(0);
    });

    await test.step("Once the PDF loads, the print dialog opens by itself, then Care goes back", async () => {
      await loadPrintFrame(page, "Appointments");
      await expect
        .poll(() => printCalls(page))
        .toEqual([{ target: "iframe", title: "Appointments" }]);
      await expect(page).toHaveURL(`/facility/${facilityId}/overview`);
    });
  });
});
