import { type APIRequestContext, expect, test } from "@playwright/test";
import { SEEDED_MEDICINES } from "tests/helper/inventory";
import {
  createQuestionnaireEncounter,
  submitAndExpectSuccess,
} from "tests/helper/questionnaire";
import { getApiHeaders, getApiUrl } from "tests/helper/utils";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

// A fixture pharmacy product. An order for a product has no coded medication.
const PRODUCT = SEEDED_MEDICINES.paracetamol;
const PRESCRIBER_USERNAME = "care-fac-admin";

interface UserName {
  first_name: string;
  last_name: string;
  prefix?: string | null;
  suffix?: string | null;
  username: string;
}

// Mirrors formatName in src/Utils/utils.ts. Fixture names are random.
async function getDisplayName(request: APIRequestContext, path: string) {
  const response = await request.get(`${getApiUrl()}/api/v1/users/${path}/`, {
    headers: getApiHeaders(),
  });
  expect(response.ok()).toBe(true);
  const user = (await response.json()) as UserName;
  return (
    [user.prefix, user.first_name, user.last_name, user.suffix]
      .map((part) => part?.trim())
      .filter(Boolean)
      .join(" ") || user.username
  );
}

function escapeRegExp(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

test("Administer dialog shows the product name, the prescriber and who recorded the last dose", async ({
  page,
  browser,
  request,
  baseURL,
}) => {
  const facilityId = getFacilityId();
  // The admin places the order, but names another user as its requester, and
  // the nurse records the dose, so each line must name a different person.
  const creatorName = await getDisplayName(request, "getcurrentuser");
  const prescriberName = await getDisplayName(request, PRESCRIBER_USERNAME);
  const recorderName = await getDisplayName(request, "care-nurse");
  // An encounter of its own keeps this order the only one on the chart.
  const { patientId, encounterId } =
    await createQuestionnaireEncounter(facilityId);
  const encounterUrl = `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}`;

  await test.step("Admin prescribes a pharmacy product with another requester", async () => {
    await page.goto(`${encounterUrl}/questionnaire/medication_request`);
    await page.getByText("Add Medication").click();
    await page.getByRole("tab", { name: "Product" }).click();
    await page.getByPlaceholder("Search products").fill(PRODUCT.search);
    await page.getByRole("option", { name: PRODUCT.name }).click();

    await page.getByText("eg. 1-0-1").first().click();
    await page.getByPlaceholder("Type eg. 1-0-1").fill("Q1H");
    await page.getByRole("option", { name: "Q1H (Every 1 hour)" }).click();

    // The requester column is one of the advanced fields.
    await page.getByTitle("Show Advanced Fields").first().click();
    await page.getByRole("combobox").filter({ hasText: creatorName }).click();
    await page
      .getByPlaceholder("Search", { exact: true })
      .fill(PRESCRIBER_USERNAME);
    await page
      .getByRole("option")
      .filter({ hasText: PRESCRIBER_USERNAME })
      .click();
    await expect(
      page.getByRole("combobox").filter({ hasText: prescriberName }),
    ).toBeVisible();

    await submitAndExpectSuccess(page);
  });

  const nurseContext = await browser.newContext({
    baseURL,
    storageState: "tests/.auth/nurse.json",
  });
  try {
    const nursePage = await nurseContext.newPage();
    const dialog = nursePage.getByRole("dialog");
    const administerButton = nursePage.getByRole("button", {
      name: "Administer",
      exact: true,
    });
    const prescribedLine = dialog.getByText(/^Prescribed /);
    const lastAdministeredLine = dialog.getByText(/^Last administered /);
    const prescribedText = new RegExp(
      `^Prescribed .+ ago by ${escapeRegExp(prescriberName)}$`,
    );

    await test.step("Before any dose, the dialog names the product and the prescriber", async () => {
      await nursePage.goto(`${encounterUrl}/medicines`);
      await nursePage
        .getByRole("tab", { name: "Administration", exact: true })
        .click();
      await administerButton.click();

      await expect(
        dialog.getByRole("heading", { name: PRODUCT.name }),
      ).toBeVisible();
      await expect(prescribedLine).toHaveText(prescribedText);
      await expect(lastAdministeredLine).toHaveCount(0);
    });

    await test.step("Nurse records a dose", async () => {
      const saved = nursePage.waitForResponse(
        (response) =>
          response.url().includes("/medication/administration/upsert/") &&
          response.request().method() === "POST",
      );
      await dialog.getByRole("button", { name: "Administer Medicine" }).click();
      expect((await saved).ok()).toBe(true);
      await expect(
        nursePage.getByText("Medicine Administration saved"),
      ).toBeVisible();
      await expect(dialog).toBeHidden();
    });

    await test.step("After the dose, the dialog names who recorded it", async () => {
      await administerButton.click();

      await expect(
        dialog.getByRole("heading", { name: PRODUCT.name }),
      ).toBeVisible();
      await expect(lastAdministeredLine).toHaveText(
        new RegExp(
          `^Last administered .+ ago · Recorded by ${escapeRegExp(recorderName)}$`,
        ),
      );
      await expect(prescribedLine).toHaveText(prescribedText);
    });
  } finally {
    await nurseContext.close();
  }
});
