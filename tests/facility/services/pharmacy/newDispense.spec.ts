import { expect, type Page, test } from "@playwright/test";
import { openServiceLocation } from "tests/facility/services/helpers";
import { listOrderDispenses } from "tests/helper/pharmacy";
import { expectToast } from "tests/helper/ui";

import {
  addMedicationPicker,
  createPharmacyPatient,
  dispenseOrdersPath,
  orderStatusBadge,
  type PharmacyPatient,
  pickProduct,
  retryLockedBillingWrites,
  seedMedicine,
  stockOf,
} from "./pharmacySetup";

test.use({ storageState: "tests/.auth/user.json" });

/** Opens the Pharmacy from Services, which remembers it for dispensing. */
async function openPharmacyFromServices(page: Page, patient: PharmacyPatient) {
  const path = await openServiceLocation(
    page,
    patient.facilityId,
    "Main Pharmacy",
    patient.pharmacy.name,
  );
  expect(path).toBe(patient.pharmacyPath);
}

/** The patient home in the dispense flow, as New Dispense opens it. */
function dispenseHomePath(patient: PharmacyPatient) {
  return `/facility/${patient.facilityId}/patients/home?${new URLSearchParams({
    phone_number: patient.phoneNumber,
    year_of_birth: String(patient.yearOfBirth),
    partial_id: patient.id.slice(0, 5),
    flow: "dispense",
  })}`;
}

test.describe("Dispense medicines without a prescription", () => {
  test("New Dispense through the patient home bills a medicine that was not prescribed", async ({
    page,
  }) => {
    const patient = await createPharmacyPatient();
    const medicine = await seedMedicine();
    // Billing issues an invoice on the fixture facility, whose numbering
    // other specs lock while they bill.
    await retryLockedBillingWrites(page, patient.facilityId);

    await test.step("Pick the patient in New Dispense", async () => {
      await openPharmacyFromServices(page, patient);
      await page.goto(`${patient.pharmacyPath}/medication_requests`);
      await page.getByRole("button", { name: /^New Dispense/ }).click();
      const sheet = page.getByRole("dialog", { name: "New Dispense" });
      await expect(
        sheet.getByText("Select a patient to dispense medication"),
      ).toBeVisible();
      await sheet
        .getByRole("combobox", { name: "Select Patient", exact: true })
        .pressSequentially(patient.phoneNumber.replace(/^\+91/, ""), {
          delay: 50,
        });
      await page.getByRole("option", { name: patient.name }).click();
      // A phone search finds a partial record: confirm the year of birth
      await page
        .getByRole("textbox", { name: /year of birth/i })
        .fill(String(patient.yearOfBirth));
      await page.getByRole("button", { name: "Verify" }).click();
      await expect(
        sheet.getByText(`Create dispense for ${patient.name}`),
      ).toBeVisible();
      await sheet.getByRole("button", { name: "Proceed to Dispense" }).click();
      await expect(page).toHaveURL(/\/patients\/home\?.*flow=dispense/);
    });

    await test.step("Dispense Medicine on the encounter opens an empty bill", async () => {
      await page.getByRole("link", { name: "Dispense Medicine" }).click();
      await expect(page).toHaveURL(
        new RegExp(
          `/medication_requests/patient/${patient.id}/bill/dispense/${patient.encounterId}$`,
        ),
      );
      await expect(
        page.getByRole("heading", { name: "Bill Medications" }),
      ).toBeVisible();
      await expect(
        page.getByText("No Medications", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText("Use the field below to add medications to this bill"),
      ).toBeVisible();
    });

    await test.step("Add the medicine", async () => {
      await pickProduct(
        page,
        addMedicationPicker(page),
        medicine.productKnowledge.name,
      );
      const sheet = page.getByRole("dialog", { name: "Add Medication" });
      await expect(sheet.getByRole("spinbutton")).toHaveValue("1");
      await sheet.getByRole("button", { name: /^Add Medication/ }).click();
      await expect(sheet).toBeHidden();
      await expect(page.getByText("Other Items")).toBeVisible();
      await expect(page.getByText("(1 items)")).toBeVisible();
      await expect(page.getByTitle(medicine.lotNumber)).toBeVisible();
    });

    await test.step("Bill it", async () => {
      await page.getByRole("button", { name: /^Bill Selected/ }).click();
      await expectToast(page, "Medications billed successfully");
      await expect(orderStatusBadge(page)).toHaveText("Status: In Progress");
      await expect(
        page.getByRole("dialog", { name: "Collect Payment" }),
      ).toBeVisible();
      const dispenseOrderId = new URL(page.url()).pathname.split("/").at(-1)!;
      const [dispense] = await listOrderDispenses(
        dispenseOrderId,
        patient.pharmacy.id,
      );
      expect(Number(dispense.quantity)).toBe(1);
      expect(dispense.charge_item?.paid_invoice?.status).toBe("issued");
      expect(await stockOf(medicine)).toBe(9);
    });

    await test.step("The order is listed under Pending", async () => {
      await page.goto(dispenseOrdersPath(patient, "pending"));
      const row = page.getByRole("row").filter({ hasText: patient.name });
      await expect(row).toHaveCount(1);
      await expect(row.getByRole("cell").nth(1)).toHaveText("In Progress");
    });
  });

  test("the Add Medication sheet computes the quantity from the dose, frequency and duration", async ({
    page,
  }) => {
    const patient = await createPharmacyPatient();
    const medicine = await seedMedicine();

    await page.goto(
      `${patient.pharmacyPath}/medication_requests/patient/${patient.id}/bill/dispense/${patient.encounterId}`,
    );
    await pickProduct(
      page,
      addMedicationPicker(page),
      medicine.productKnowledge.name,
    );
    const sheet = page.getByRole("dialog", { name: "Add Medication" });
    const add = sheet.getByRole("button", { name: /^Add Medication/ });
    const quantity = sheet.getByRole("spinbutton");

    await test.step("It starts at 1 tablet as needed, with no duration", async () => {
      await expect(sheet.getByText("SOS (As needed)")).toBeVisible();
      await expect(
        sheet.getByRole("textbox", { name: "Duration" }),
      ).toBeDisabled();
      await expect(
        sheet.getByText("Required Quantity: 1 tablets (PRN)"),
      ).toBeVisible();
      await expect(quantity).toHaveValue("1");
      await expect(add).toBeEnabled();
    });

    await test.step("1-0-1 for 3 days needs 6 tablets", async () => {
      await sheet
        .getByRole("combobox")
        .filter({ hasText: "SOS (As needed)" })
        .click();
      await page.getByPlaceholder("Type eg. 1-0-1").fill("1-0-1");
      await page.getByRole("option", { name: "1-0-1 (Twice a day)" }).click();
      const duration = sheet.getByRole("textbox", { name: "Duration" });
      await expect(duration).toBeEnabled();
      await duration.click();
      await duration.fill("3 days");
      await page
        .locator('[data-slot="popover-content"]')
        .getByRole("button", { name: "3 days", exact: true })
        .click();
      await expect(
        sheet.getByText("Required Quantity: 6 tablets"),
      ).toBeVisible();
      await expect(quantity).toHaveValue("6");
    });

    await test.step("A lot without a quantity cannot be added", async () => {
      await quantity.fill("");
      await expect(
        sheet.getByText("Quantity must be greater than 0"),
      ).toBeVisible();
      await expect(add).toBeDisabled();
      await quantity.fill("11");
      await expect(sheet.getByText("Insufficient stock")).toBeVisible();
      await expect(add).toBeDisabled();
    });
  });

  test("Dispense Medicine shows only once a pharmacy is opened from Services", async ({
    page,
  }) => {
    const patient = await createPharmacyPatient();

    await page.goto(dispenseHomePath(patient));
    await expect(
      page.getByRole("heading", { name: patient.name }),
    ).toBeVisible();
    // The encounter is listed, without a way to dispense from it
    await expect(
      page.getByRole("link", { name: "View Encounter" }),
    ).toHaveAttribute("href", new RegExp(`/encounter/${patient.encounterId}/`));
    await expect(
      page.getByRole("link", { name: "Dispense Medicine" }),
    ).toHaveCount(0);

    await openPharmacyFromServices(page, patient);
    await page.goto(dispenseHomePath(patient));
    await expect(
      page.getByRole("link", { name: "Dispense Medicine" }),
    ).toHaveAttribute(
      "href",
      `${patient.pharmacyPath}/medication_requests/patient/${patient.id}/bill/dispense/${patient.encounterId}`,
    );
  });
});
