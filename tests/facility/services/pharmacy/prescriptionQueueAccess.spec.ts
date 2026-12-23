import { expect, type Page, test } from "@playwright/test";
import { createRoleUser, newSignedInPage } from "tests/helper/roleUser";
import { expectToast } from "tests/helper/ui";

import {
  createPharmacyPatient,
  type PharmacyPatient,
  prescribe,
  seedMedicine,
} from "./pharmacySetup";

/** The rows of the queue that list a prescription (each has View Rx). */
function queueRows(page: Page) {
  return page
    .getByRole("row")
    .filter({ has: page.getByRole("link", { name: "View Rx" }) });
}

async function openQueue(page: Page, patient: PharmacyPatient, search = "") {
  await page.goto(`${patient.pharmacyPath}/medication_requests${search}`);
  await expect(
    page.getByRole("heading", { name: "Prescription Queue" }),
  ).toBeVisible();
}

test.describe("Who can see the prescription queue", () => {
  let patient: PharmacyPatient;
  let prescriptionId: string;

  test.beforeEach(async () => {
    patient = await createPharmacyPatient();
    const medicine = await seedMedicine();
    ({ prescriptionId } = await prescribe(patient, medicine));
  });

  test.describe("as Staff without the Pharmacist role", () => {
    test.use({ storageState: "tests/.auth/staff.json" });

    test("the queue is refused and lists no prescriptions", async ({
      page,
    }) => {
      const summary = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname ===
          `/api/v1/facility/${patient.facilityId}/medication_prescription/summary/`,
      );

      await test.step("Open the Pharmacy's prescription queue", async () => {
        await openQueue(page, patient);
      });

      await test.step("The queue is refused and lists no prescriptions", async () => {
        expect((await summary).status()).toBe(403);
        await expectToast(
          page,
          "You do not have permission to view this facility",
        );
        await expect(queueRows(page)).toHaveCount(0);
        await expect(page.getByText(patient.name)).toHaveCount(0);
      });
    });
  });

  test("a Pharmacist sees the facility's prescriptions", async ({
    browser,
  }) => {
    const pharmacist = await createRoleUser({ role: "Pharmacist" });
    const { context, page } = await newSignedInPage(browser, pharmacist);
    try {
      await test.step("The queue lists prescriptions", async () => {
        await openQueue(page, patient);
        await expect(queueRows(page).first()).toBeVisible();
        await expect(
          page.getByText("You do not have permission to view this facility"),
        ).toHaveCount(0);
      });

      await test.step("It lists the patient's new prescription", async () => {
        await openQueue(
          page,
          patient,
          `?${new URLSearchParams({
            patient_external_id: patient.id,
            patient_name: patient.name,
          })}`,
        );
        await expect(queueRows(page)).toHaveCount(1);
        await expect(
          queueRows(page).getByRole("link", { name: "View Rx" }),
        ).toHaveAttribute(
          "href",
          `${patient.pharmacyPath}/medication_requests/patient/${patient.id}/prescriptions/${prescriptionId}`,
        );
      });
    } finally {
      await context.close();
    }
  });
});
