import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { adminApiHeaders, apiBaseUrl } from "tests/helper/questionnaireV2";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

/** Prescribes a fixture medication product and returns the prescription id. */
async function createPrescription(
  patientId: string,
  encounterId: string,
): Promise<string> {
  const headers = adminApiHeaders();

  const productsResponse = await fetch(
    `${apiBaseUrl()}/api/v1/product_knowledge/?product_type=medication&limit=1`,
    { headers },
  );
  const products = (await productsResponse.json()) as {
    results: { id: string }[];
  };
  const productId = products.results[0]?.id;
  if (!productId) throw new Error("No medication product to prescribe");

  const response = await fetch(
    `${apiBaseUrl()}/api/v1/patient/${patientId}/medication/request/upsert/`,
    {
      method: "POST",
      headers,
      body: JSON.stringify({
        datapoints: [
          {
            status: "active",
            intent: "order",
            category: "inpatient",
            priority: "routine",
            do_not_perform: false,
            requested_product: productId,
            encounter: encounterId,
            authored_on: new Date().toISOString(),
            create_prescription: {
              alternate_identifier: faker.string.alphanumeric(12),
            },
            dosage_instruction: [{ as_needed_boolean: false }],
          },
        ],
      }),
    },
  );
  if (!response.ok) {
    throw new Error(
      `Failed to create prescription: ${response.status} — ${await response.text()}`,
    );
  }
  const [request] = (await response.json()) as {
    prescription: { id: string };
  }[];
  return request.prescription.id;
}

async function openPrescriptions(
  page: Page,
  facilityId: string,
  patientId: string,
  encounterId: string,
) {
  await page.goto(
    `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/medicines`,
  );
  await expect(
    page.getByText("Medications from all prescriptions"),
  ).toBeVisible();
}

test.describe("Prescription print shortcut", () => {
  let facilityId: string;
  let patientId: string;
  let encounterId: string;

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    ({ patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId));
  });

  test("P prints all prescriptions of the encounter", async ({ page }) => {
    await createPrescription(patientId, encounterId);
    await openPrescriptions(page, facilityId, patientId, encounterId);

    const printAll = page.getByRole("link", {
      name: "Print All Prescriptions",
    });
    await expect(printAll).toBeEnabled();
    await expect(printAll.locator("[data-shortcut-id]")).toHaveText("P");

    await page.keyboard.press("p");

    await expect(page).toHaveURL(
      new RegExp(`/encounter/${encounterId}/prescriptions/print$`),
    );
  });

  test("P prints only the selected prescription", async ({ page }) => {
    const prescriptionId = await createPrescription(patientId, encounterId);
    await openPrescriptions(page, facilityId, patientId, encounterId);

    await page.getByText(/^Prescribed by:/).click();

    const print = page.getByRole("link", { name: /^Print(?! All)/ });
    await expect(print).toBeEnabled();
    await expect(
      page.getByRole("link", { name: "Print All Prescriptions" }),
    ).toHaveCount(0);

    await page.keyboard.press("p");

    await expect(page).toHaveURL(
      new RegExp(`/prescription/${prescriptionId}/print$`),
    );
  });

  test("Print All does nothing without medications", async ({ page }) => {
    await openPrescriptions(page, facilityId, patientId, encounterId);

    const printAll = page.getByRole("link", {
      name: "Print All Prescriptions",
    });
    await expect(printAll).toHaveAttribute("aria-disabled", "true");
    await expect(printAll).toHaveCSS("opacity", "0.5");

    const url = page.url();
    await page.keyboard.press("p");
    // A real click would wait for the link to become enabled.
    await printAll.dispatchEvent("click");

    await expect(page).toHaveURL(url);
  });
});
