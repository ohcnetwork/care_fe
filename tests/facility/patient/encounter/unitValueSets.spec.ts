import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import { getEncounterId } from "tests/support/encounterId";
import { getFacilityId } from "tests/support/facilityId";
import { getPatientId } from "tests/support/patientId";

test.use({ storageState: "tests/.auth/user.json" });

// An instance may switch its dosage units from UCUM to another terminology.
// These tests serve system-dosage-units as SNOMED CT, as such an instance
// would, and check that the forms keep working without UCUM.
const SNOMED = "http://snomed.info/sct";
const SNOMED_DOSE_UNITS = [
  { system: SNOMED, code: "732936001", display: "Tablet" },
  { system: SNOMED, code: "258684004", display: "mg" },
  { system: SNOMED, code: "258773002", display: "mL" },
  { system: SNOMED, code: "258997004", display: "IU" },
];
const CAPSULE = { system: SNOMED, code: "732937005", display: "Capsule" };
const vaccine = {
  system: "http://hl7.org/fhir/sid/cvx",
  code: "08",
  display: "Hepatitis B vaccine",
};

/**
 * Serves system-dosage-units as SNOMED CT units: a short list, or (`long`) a
 * whole hierarchy, more units than one expansion returns.
 */
async function serveSnomedDosageUnits(page: Page, { long = false } = {}) {
  await page.route("**/api/v1/valueset/expand_slug/", async (route) => {
    const { slug, search } = route.request().postDataJSON() as {
      slug: string;
      search: string;
    };
    if (slug !== "system-dosage-units") return route.fallback();
    const results = long
      ? search
        ? [CAPSULE].filter(({ display }) =>
            display.toLowerCase().startsWith(search.toLowerCase()),
          )
        : Array.from({ length: 99 }, (_, index) => ({
            system: SNOMED,
            code: String(900000 + index),
            display: `Unit ${index}`,
          }))
      : // The terminology server sorts an expansion by code.
        [...SNOMED_DOSE_UNITS].sort((a, b) => a.code.localeCompare(b.code));
    const include = long
      ? [
          {
            system: SNOMED,
            filter: [{ property: "concept", op: "is-a", value: "767524001" }],
          },
        ]
      : [{ system: SNOMED, concept: SNOMED_DOSE_UNITS }];
    await route.fulfill({
      json: {
        valueset: { id: faker.string.uuid(), slug, compose: { include } },
        results: results.map((code) => ({ ...code, designation: [] })),
      },
    });
  });
}

async function openPrescriptionDose(page: Page) {
  await page.goto(
    `/facility/${getFacilityId()}/patient/${getPatientId()}/encounter/${getEncounterId()}/questionnaire/medication_request`,
  );
  await page
    .getByRole("combobox")
    .filter({ hasText: /Add Medication/i })
    .click();
  await page.getByRole("tab", { name: "Medication" }).click();
  await page
    .getByPlaceholder(/Search Medications/i)
    .fill("Senna 15 mg oral tablet");
  await page
    .getByRole("option", { name: "Senna 15 mg oral tablet", exact: true })
    .click();
  return page.locator('input[placeholder="Enter a number..."]:not([disabled])');
}

test.describe("Dosage units of another terminology", () => {
  test("a prescription dose offers them in the valueset's order and Enter keeps the unit shown", async ({
    page,
  }) => {
    await serveSnomedDosageUnits(page);
    const dose = await openPrescriptionDose(page);

    await dose.pressSequentially("2");
    await expect(page.getByRole("option")).toHaveText([
      "2 Tablet",
      "2 mg",
      "2 mL",
      "2 IU",
    ]);
    await dose.press("Enter");
    await expect(dose).toHaveValue("2");
    await expect(dose.locator("xpath=..")).toContainText("Tablet");

    // A picked unit is listed first, so Enter after more digits keeps it.
    await dose.pressSequentially("5");
    await page.getByRole("option", { name: "25 mg", exact: true }).click();
    await dose.pressSequentially("0");
    await expect(page.getByRole("option").first()).toHaveText("250 mg");
    await dose.press("Enter");
    await expect(dose).toHaveValue("250");
    await expect(dose.locator("xpath=..")).toContainText("mg");
  });

  test("an immunization defaults to their mL and saves it", async ({
    page,
  }) => {
    await page.route("**/api/v1/valueset/expand_slug/", async (route) => {
      const { slug } = route.request().postDataJSON() as { slug: string };
      await route.fulfill({
        json: {
          valueset: { id: faker.string.uuid(), slug },
          results: [{ ...vaccine, designation: [] }],
        },
      });
    });
    await serveSnomedDosageUnits(page);
    let saved: { dose_quantity?: unknown } | undefined;
    await page.route("**/immunization/record/", async (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      saved = route.request().postDataJSON();
      await route.fulfill({ json: { id: faker.string.uuid() } });
    });
    await page.goto(
      `/facility/${getFacilityId()}/patient/${getPatientId()}/encounter/${getEncounterId()}/immunizations`,
    );
    await page.getByRole("button", { name: "Record immunization" }).click();

    const sheet = page.getByRole("dialog", { name: "Record immunization" });
    await expect(
      sheet.getByRole("combobox", { name: "Unit", exact: true }),
    ).toHaveText("mL");
    await sheet.getByRole("combobox", { name: "Vaccine", exact: true }).click();
    await page.getByRole("option", { name: vaccine.display }).click();
    await sheet.getByRole("spinbutton", { name: "Dose" }).fill("0.5");
    await sheet.getByRole("button", { name: "Save immunization" }).click();

    await expect.poll(() => saved).toBeDefined();
    expect(saved!.dose_quantity).toEqual({
      value: "0.5",
      unit: { system: SNOMED, code: "258773002", display: "mL" },
    });
  });

  test("a prescription dose searches a valueset too long to list by the text after the number", async ({
    page,
  }) => {
    await serveSnomedDosageUnits(page, { long: true });
    const dose = await openPrescriptionDose(page);

    await dose.pressSequentially("2 caps");
    await page.getByRole("option", { name: "2 Capsule", exact: true }).click();
    await expect(dose).toHaveValue("2");
    await expect(dose.locator("xpath=..")).toContainText("Capsule");
  });
});
