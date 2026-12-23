import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import {
  printCalls,
  readPrintedText,
  readSharedPdfPages,
  shareCalls,
  stubWindowPrint,
} from "tests/helper/printPdf";
import { apiRequest } from "tests/helper/roleUser";
import { getFacilityId } from "tests/support/facilityId";

import {
  createResourceRequest,
  currentUserName,
  resourcePaths,
  setResourceStatus,
} from "./resourceSetup";

test.use({ storageState: "tests/.auth/user.json" });

// Print a resource request letter
// (flows/facility/resource-request/print-resource-request-letter.mdx).

const facilityId = getFacilityId();
const paths = resourcePaths(facilityId);

/** Waits for the letter's preview and returns the text of its PDF. */
async function letterText(page: Page) {
  await expect(
    page.getByRole("heading", { name: "Request Letter" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: /^Print/ })).toBeEnabled({
    timeout: 30_000,
  });
  return readPrintedText(page);
}

test.describe("Resource request letter", () => {
  test("the letter shows the request and who approved it", async ({ page }) => {
    const suffix = faker.string.alphanumeric(8);
    const author = await currentUserName();
    const origin = await apiRequest<{ name: string }>(
      `/api/v1/facility/${facilityId}/`,
    );
    const emergency = await createResourceRequest({
      title: `Ventilator ${suffix}`,
      reason: `Two patients need ventilation ${suffix}`,
      category: "comfort_devices",
      emergency: true,
    });
    await setResourceStatus(emergency.id, "approved");
    await stubWindowPrint(page, { canShare: false });

    await test.step("Request Letter opens the preview", async () => {
      await page.goto(paths.details(emergency.id));
      await page.getByRole("link", { name: "Request Letter" }).click();
      await expect(page).toHaveURL(paths.print(emergency.id));
    });

    await test.step("The letter has the request, its status and its approver", async () => {
      const text = await letterText(page);
      expect(text).toContain(`Reference No: ${emergency.id}`);
      expect(text).toContain(origin.name);
      expect(text).toContain(`Request for Ventilator ${suffix}`);
      expect(text).toContain(
        "This is to request the following resource on emergency basis:",
      );
      expect(text).toContain("Comfort Devices");
      expect(text).toContain(`Two patients need ventilation ${suffix}`);
      expect(text).toMatch(/Current Status:? Approved/);
      expect(text).toMatch(new RegExp(`Requested By:? ${author}`));
      expect(text).toMatch(new RegExp(`Approved by:? ${author}`));
    });

    await test.step("Print hands the letter to the browser; Back returns", async () => {
      await page.getByRole("button", { name: /^Print/ }).click();
      await expect.poll(async () => (await printCalls(page)).length).toBe(1);
      await page.getByRole("button", { name: /^Back/ }).click();
      await expect(page).toHaveURL(paths.details(emergency.id));
      await expect(
        page.getByText(`Ventilator ${suffix}`, { exact: true }),
      ).toBeVisible();
    });
  });

  test("a regular pending request has no emergency line and no approver", async ({
    page,
  }) => {
    const created = await createResourceRequest({
      title: `Wheelchair ${faker.string.alphanumeric(8)}`,
    });
    await stubWindowPrint(page, { canShare: false });
    await page.goto(paths.print(created.id));

    const text = await letterText(page);
    expect(text).toContain(`Request for ${created.title}`);
    expect(text).toContain("This is to request the following resource:");
    expect(text).not.toContain("on emergency basis");
    expect(text).toMatch(/Current Status:? Pending/);
    expect(text).not.toMatch(/Approved by|Rejected by/);
  });

  test("a touch device offers Share, which shares the letter as a PDF", async ({
    browser,
  }) => {
    const created = await createResourceRequest({
      title: `Share letter ${faker.string.alphanumeric(8)}`,
    });
    const context = await browser.newContext({
      storageState: "tests/.auth/user.json",
      hasTouch: true,
      isMobile: true,
      viewport: { width: 390, height: 844 },
    });
    try {
      const page = await context.newPage();
      await stubWindowPrint(page);
      await page.goto(paths.print(created.id));
      const share = page.getByRole("button", { name: /^Share/ });
      await expect(share).toBeEnabled({ timeout: 30_000 });
      await expect(page.getByRole("button", { name: /^Print/ })).toHaveCount(0);
      await share.click();
      await expect.poll(async () => (await shareCalls(page)).length).toBe(1);
      const [call] = await shareCalls(page);
      expect(call.title).toBe("Request Letter");
      expect(call.files).toEqual([
        expect.objectContaining({
          name: "Request Letter.pdf",
          type: "application/pdf",
        }),
      ]);
      expect((await readSharedPdfPages(page)).join(" ")).toContain(
        `Request for ${created.title}`,
      );
      expect(await printCalls(page)).toEqual([]);
    } finally {
      await context.close();
    }
  });
});
