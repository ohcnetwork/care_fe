import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import { openServiceLocation } from "tests/facility/services/helpers";
import { createTestPatient } from "tests/helper/patient";
import { getApiHeaders, getApiUrl } from "tests/helper/utils";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

test("lists patient-linked delivery orders as medication returns", async ({
  page,
}) => {
  const facilityId = getFacilityId();
  const pharmacyPath = await openServiceLocation(
    page,
    facilityId,
    "Main Pharmacy",
    "Pharmacy",
  );
  const locationId = pharmacyPath.match(/\/locations\/([^/]+)/)?.[1];
  if (!locationId) {
    throw new Error(`Could not find location ID in ${pharmacyPath}`);
  }

  // A patient of its own, so the fixture patient gets no return.
  const patientId = await createTestPatient("E2E Return");
  const returnName = `Medication return ${faker.string.alphanumeric(10)}`;
  const response = await page.request.post(
    `${getApiUrl()}/api/v1/facility/${facilityId}/order/delivery/`,
    {
      headers: getApiHeaders(),
      data: {
        name: returnName,
        status: "draft",
        destination: locationId,
        patient: patientId,
        extensions: {},
      },
    },
  );
  await expect(response).toBeOK();

  // The backend defaults this endpoint to supply orders; patient-linked returns
  // are included only when the list sends patient_return=true.
  await page.goto(`${pharmacyPath}/medication_return`);

  const returnRow = page.getByRole("row").filter({ hasText: returnName });
  await expect(returnRow).toBeVisible();
  const patient = await page.request.get(
    `${getApiUrl()}/api/v1/patient/${patientId}/`,
    { headers: getApiHeaders() },
  );
  await expect(patient).toBeOK();
  const { name: patientName } = (await patient.json()) as { name: string };
  // Name · Patient · Return To · Created On · Status · Actions
  const cells = returnRow.getByRole("cell");
  await expect(cells.nth(0)).toHaveText(returnName);
  await expect(cells.nth(1)).toHaveText(patientName);
  await expect(cells.nth(2)).toHaveText("Pharmacy");
  await expect(cells.nth(4)).toHaveText("Draft");
  await returnRow.getByRole("link", { name: "View" }).click();
  await expect(page.getByRole("heading", { name: returnName })).toBeVisible();
});
