import { expect, test } from "@playwright/test";
import { getEncounterCreateDialog } from "tests/facility/patient/encounter/encounterFormHelpers";
import { openServiceLocation } from "tests/facility/services/helpers";
import { apiList } from "tests/helper/api";
import { retryEncounterCreateOnLock } from "tests/helper/appointments";
import { selectDepartment } from "tests/helper/departmentSelect";
import {
  expectPatientHome,
  fillRequiredFieldsAndSubmit,
  generatePatientData,
} from "tests/helper/patientForm";
import { getPharmacyLocation, listOrderDispenses } from "tests/helper/pharmacy";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import {
  addMedicationPicker,
  orderStatusBadge,
  pickProduct,
  retryLockedBillingWrites,
  seedMedicine,
  stockOf,
} from "./pharmacySetup";

test.use({ storageState: "tests/.auth/user.json" });

/** A department of the fixture facility. */
const DEPARTMENT = "General Medicine";

test.describe("Dispense to a walk-in patient", () => {
  // retryLockedBillingWrites answers billing writes with route.fetch(); wait
  // for one still in flight so it can't fail the test after it ends.
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: "wait" });
  });

  test("New Dispense registers the patient, creates an encounter and bills a medicine", async ({
    page,
  }) => {
    const facilityId = getFacilityId();
    const pharmacy = await getPharmacyLocation(facilityId);
    const pharmacyPath = `/facility/${facilityId}/locations/${pharmacy.id}`;
    const medicine = await seedMedicine();
    const walkIn = generatePatientData();
    // The backend refuses a create that meets another one (encounter
    // creation, invoice numbering, stock); send it again like a user would.
    await retryEncounterCreateOnLock(page);
    await retryLockedBillingWrites(page, facilityId);

    await test.step("Open the pharmacy from Services and click New Dispense", async () => {
      const path = await openServiceLocation(
        page,
        facilityId,
        "Main Pharmacy",
        pharmacy.name,
      );
      expect(path).toBe(pharmacyPath);
      await page.goto(`${pharmacyPath}/medication_requests`);
      await page.getByRole("button", { name: /^New Dispense/ }).click();
      const sheet = page.getByRole("dialog", { name: "New Dispense" });
      await expect(
        sheet.getByText("Select a patient to dispense medication"),
      ).toBeVisible();
      await sheet.getByRole("button", { name: "Add New Patient" }).click();
      await expect(page).toHaveURL(/\/patient\/create\?.*flow=dispense/);
      await expect(
        page.getByRole("heading", { name: "Register New Patient" }),
      ).toBeVisible();
    });

    const patientId =
      await test.step("Register the walk-in patient", async () => {
        // Checks "Patient Registered Successfully"
        const id = await fillRequiredFieldsAndSubmit(page, walkIn);
        await expectPatientHome(page, walkIn.name);
        await expect(page).toHaveURL(/[?&]flow=dispense/);
        return id;
      });

    const encounterId =
      await test.step("Create Encounter opens Bill Medications for it", async () => {
        await page.getByRole("button", { name: /Create Encounter/ }).click();
        const dialog = getEncounterCreateDialog(page);
        await expect(dialog).toBeVisible();
        await dialog.getByRole("button", { name: "Ambulatory" }).click();
        await selectDepartment(page, dialog, DEPARTMENT, { multiple: true });
        const created = page.waitForResponse(
          (response) =>
            new URL(response.url()).pathname === "/api/v1/encounter/" &&
            response.request().method() === "POST",
        );
        await dialog.getByRole("button", { name: "Create Encounter" }).click();
        const response = await created;
        expect(response.ok(), await response.text()).toBe(true);
        const { id } = (await response.json()) as { id: string };
        await expect(page).toHaveURL(
          new RegExp(
            `${pharmacyPath}/medication_requests/patient/${patientId}/bill/dispense/${id}$`,
          ),
        );
        await expect(
          page.getByRole("heading", { name: "Bill Medications" }),
        ).toBeVisible();
        await expect(
          page.getByText("No Medications", { exact: true }),
        ).toBeVisible();
        return id;
      });

    await test.step("Add a medicine and bill it", async () => {
      await pickProduct(
        page,
        addMedicationPicker(page),
        medicine.productKnowledge.name,
      );
      const sheet = page.getByRole("dialog", { name: "Add Medication" });
      await expect(sheet.getByRole("spinbutton")).toHaveValue("1");
      await sheet.getByRole("button", { name: /^Add Medication/ }).click();
      await expect(sheet).toBeHidden();
      await expect(page.getByTitle(medicine.lotNumber)).toBeVisible();

      await page.getByRole("button", { name: /^Bill Selected/ }).click();
      await expectToast(page, "Medications billed successfully");
      await expect(orderStatusBadge(page)).toHaveText("Status: In Progress");
      const dispenseOrderId = new URL(page.url()).pathname.split("/").at(-1)!;
      const [dispense] = await listOrderDispenses(dispenseOrderId, pharmacy.id);
      expect(Number(dispense.quantity)).toBe(1);
      expect(dispense.charge_item?.paid_invoice?.status).toBe("issued");
      expect(await stockOf(medicine)).toBe(9);
      // The dispense belongs to the new encounter
      const inEncounter = await apiList<{ id: string }>(
        `/api/v1/medication/dispense/?encounter=${encounterId}&location=${pharmacy.id}&limit=10`,
      );
      expect(inEncounter.map(({ id }) => id)).toEqual([dispense.id]);
    });
  });
});
