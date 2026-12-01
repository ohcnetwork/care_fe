import { faker } from "@faker-js/faker";
import {
  type APIRequestContext,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { getApiHeaders, getApiUrl } from "tests/helper/utils";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

/** Opens Bill Medications for a new encounter in the seeded Pharmacy */
async function openBillMedications(page: Page, request: APIRequestContext) {
  const facilityId = getFacilityId();
  const locationsResponse = await request.get(
    `${getApiUrl()}/api/v1/facility/${facilityId}/location/?mode=kind&limit=100`,
    { headers: getApiHeaders() },
  );
  expect(locationsResponse.ok()).toBe(true);
  const locations = (await locationsResponse.json()) as {
    results: { id: string; name: string }[];
  };
  const pharmacy = locations.results.find(
    (location) => location.name === "Pharmacy",
  );
  expect(pharmacy, "The seeded facility must have a Pharmacy").toBeDefined();
  const { patientId, encounterId } =
    await createQuestionnaireEncounter(facilityId);
  return {
    pharmacyId: pharmacy!.id,
    goto: () =>
      page.goto(
        `/facility/${facilityId}/locations/${pharmacy!.id}/medication_requests/patient/${patientId}/bill/dispense/${encounterId}`,
      ),
  };
}

/** Picks a medicine in Add Medication and returns the sheet */
async function pickMedication(page: Page, name: string) {
  await page
    .getByRole("combobox")
    .filter({ hasText: "Add Medication" })
    .click();
  await page.getByRole("option", { name: "Medications", exact: true }).click();
  await page.getByRole("option", { name, exact: true }).click();
  return page.getByRole("dialog");
}

/**
 * Edits the JSON of matching API responses. The page cancels superseded
 * requests (e.g. earlier searches), and those are left unanswered.
 */
async function rewriteResponses<T>(
  page: Page,
  matches: (url: URL) => boolean,
  edit: (body: T) => void,
) {
  await page.route(matches, async (route) => {
    const response = await route.fetch().catch(() => null);
    const body = (await response?.json().catch(() => null)) as T | null;
    if (!response || !body) return;
    edit(body);
    await route.fulfill({ response, json: body }).catch(() => {});
  });
}

async function expectToFitInside(inner: Locator, outer: Locator) {
  const innerBox = await inner.boundingBox();
  const outerBox = await outer.boundingBox();
  expect(innerBox).not.toBeNull();
  expect(outerBox).not.toBeNull();
  // 1px of slack for sub-pixel rounding
  expect(innerBox!.x).toBeGreaterThanOrEqual(outerBox!.x - 1);
  expect(innerBox!.y).toBeGreaterThanOrEqual(outerBox!.y - 1);
  expect(innerBox!.x + innerBox!.width).toBeLessThanOrEqual(
    outerBox!.x + outerBox!.width + 1,
  );
  expect(innerBox!.y + innerBox!.height).toBeLessThanOrEqual(
    outerBox!.y + outerBox!.height + 1,
  );
}

test.describe("Bill Medications layout", () => {
  test("a long lot number stays inside the lot picker", async ({
    page,
    request,
  }) => {
    // One unbroken lot number, as some suppliers print them
    const longLot = faker.string.alphanumeric({
      length: 43,
      casing: "upper",
    });
    const { pharmacyId, goto } = await openBillMedications(page, request);

    await test.step("Give the pharmacy's stock a long lot number", async () => {
      await rewriteResponses<{
        results: { product: { batch?: { lot_number?: string } } }[];
      }>(
        page,
        (url) =>
          url.pathname.endsWith(`/location/${pharmacyId}/product/`) &&
          url.searchParams.has("product_knowledge"),
        (body) => {
          for (const item of body.results) {
            item.product.batch = { ...item.product.batch, lot_number: longLot };
          }
        },
      );
      await goto();
    });

    await test.step("The auto-selected lot stays on one line", async () => {
      const sheet = await pickMedication(page, "Paracetamol");
      // Auto-selected lots fade in character by character (FadeInText)
      const lot = sheet.getByTitle(longLot);
      await expect(lot).toBeVisible();
      await expectToFitInside(
        lot,
        sheet.getByRole("button").filter({ has: page.getByTitle(longLot) }),
      );
      await sheet.getByRole("button", { name: /^Add Medication/ }).click();
      await expect(sheet).toHaveCount(0);
    });

    await test.step("The lot added to the bill stays on one line", async () => {
      const lot = page.getByTitle(longLot);
      await expect(lot).toBeVisible();
      await expectToFitInside(
        lot,
        page.getByRole("button").filter({ has: lot }),
      );
    });
  });

  test.describe("on a phone", () => {
    test.use({ viewport: { width: 375, height: 812 } });

    test("the footer keeps the total readable and its buttons on screen", async ({
      page,
      request,
    }) => {
      const { goto } = await openBillMedications(page, request);
      await goto();

      const billSelected = page.getByRole("button", {
        name: /^Bill Selected/,
      });
      await expect(billSelected).toBeInViewport({ ratio: 1 });
      await expect(
        billSelected
          .locator("..")
          .getByRole("button", { name: "Cancel", exact: true }),
      ).toBeInViewport({ ratio: 1 });

      // The note used to be squeezed into a column a word or two wide
      const note = page.getByText(
        "(Final amount is calculated after invoice generation)",
      );
      await expect(note).toBeVisible();
      const noteBox = await note.boundingBox();
      expect(noteBox!.width).toBeGreaterThan(375 / 2);
    });
  });

  test("the substitution sheet wraps a long medicine name", async ({
    page,
    request,
  }) => {
    const longName = `Paracetamol 650 mg ${faker.string.alphanumeric({
      length: 60,
      casing: "upper",
    })} Extended Release Film-Coated Tablet`;
    const { goto } = await openBillMedications(page, request);

    await test.step("Give Paracetamol a long name", async () => {
      await rewriteResponses<{ results?: { name: string }[] }>(
        page,
        (url) => url.pathname === "/api/v1/product_knowledge/",
        (body) => {
          for (const item of body.results ?? []) {
            if (item.name === "Paracetamol") item.name = longName;
          }
        },
      );
      await goto();
    });

    await test.step("Add it to the bill", async () => {
      const sheet = await pickMedication(page, longName);
      await expect(sheet.getByRole("spinbutton")).toHaveValue("1");
      await sheet.getByRole("button", { name: /^Add Medication/ }).click();
      await expect(sheet).toHaveCount(0);
    });

    await test.step("The name stays inside the sheet", async () => {
      await page.getByRole("button", { name: "Sub.", exact: true }).click();
      const sheet = page.getByRole("dialog");
      const name = sheet.getByText(longName, { exact: true });
      await expect(name).toBeVisible();
      await expectToFitInside(name, sheet);
    });
  });
});
