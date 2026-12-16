import { expect, type Page, test } from "@playwright/test";
import { setEncounterStatus } from "tests/helper/encounter";
import { prescribeViaApi } from "tests/helper/medication";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { getFacilityId } from "tests/support/facilityId";

import {
  addMedicineToForm,
  expectCardToContain,
  fillDoseAndFrequency,
  fixtureUser,
  listEncounterOrders,
  loadedPrescriptionCards,
  openMedications,
  prescriptionsPanel,
  RX_MEDICINES,
} from "./prescriptionHelpers";

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Who can prescribe", () => {
  let facilityId: string;
  let patientId: string;
  let encounterId: string;
  let encounterUrl: string;

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    ({ patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId));
    encounterUrl = `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}`;
    await prescribeViaApi({
      patientId,
      encounterId,
      medication: RX_MEDICINES.senna,
    });
  });

  /** The Medication quick action on the encounter's Overview. */
  function medicationQuickAction(page: Page) {
    return page.getByRole("link", { name: "Add Medication" });
  }

  test("a completed encounter offers no Create, Edit or Medication quick action", async ({
    page,
  }) => {
    await test.step("While the encounter is open, the quick action is there", async () => {
      await page.goto(`${encounterUrl}/updates`);
      await expect(medicationQuickAction(page)).toBeVisible();
    });

    await setEncounterStatus(encounterId, "completed");

    await test.step("The prescriptions can be read and printed, not changed", async () => {
      await openMedications(page, encounterUrl);
      const [card] = await loadedPrescriptionCards(page, 1);
      expectCardToContain(card, RX_MEDICINES.senna.display);
      const panel = prescriptionsPanel(page);
      await expect(
        panel.getByRole("link", { name: /Print All Prescriptions/ }),
      ).toBeVisible();
      await expect(panel.getByRole("link", { name: "Create" })).toHaveCount(0);
      await expect(panel.getByRole("link", { name: "Edit" })).toHaveCount(0);
    });

    await test.step("Overview has no Medication quick action", async () => {
      await page.goto(`${encounterUrl}/updates`);
      await expect(page.getByText("Completed", { exact: true })).toBeVisible();
      await expect(medicationQuickAction(page)).toHaveCount(0);
    });
  });

  test("a requester without clinical write access makes the save fail and nothing is saved", async ({
    page,
  }) => {
    // Staff can't update the encounter's clinical data, so the server
    // refuses an order with Staff as its requester.
    const staff = await fixtureUser("care-staff");

    await test.step("Prescribe a medicine with Staff as its requester", async () => {
      await page.goto(`${encounterUrl}/questionnaire/medication_request`);
      await addMedicineToForm(page, RX_MEDICINES.zinc);
      await fillDoseAndFrequency(page, "1", {
        input: "1-0-1",
        display: "1-0-1 (Twice a day)",
      });
      await page.getByTitle("Show Advanced Fields").first().click();
      await page
        .getByRole("combobox")
        .filter({ hasText: "Admin User" })
        .click();
      // The picker lists the facility's users 50 at a time, and other tests
      // add users to the facility, so search for this one.
      await page
        .getByRole("combobox", { name: "Search", exact: true })
        .fill("care-staff");
      await page
        .getByRole("option", { name: `${staff.name} care-staff` })
        .click();
      await expect(
        page.getByRole("combobox").filter({ hasText: staff.name }),
      ).toBeVisible();
    });

    await test.step("The server refuses the save", async () => {
      const batch = page.waitForResponse(
        (response) =>
          response.url().includes("/api/v1/batch_requests/") &&
          response.request().method() === "POST",
      );
      await page.getByRole("button", { name: "Save Changes" }).click();
      const body = JSON.stringify(await (await batch).json());
      expect(body).toContain(
        "Requester does not have permission to update encounter",
      );
      await expect(
        page.getByText("Questionnaire submitted successfully"),
      ).toHaveCount(0);
    });

    await test.step("The form stays open and nothing is saved", async () => {
      // The form stays open with a general error; the server's reason is not shown.
      await expect(
        page
          .locator("li[data-sonner-toast]")
          .filter({ hasText: "Failed to submit questionnaire" }),
      ).toBeVisible();
      await expect(page).toHaveURL(/\/questionnaire\/medication_request$/);

      const orders = await listEncounterOrders(patientId, encounterId);
      expect(orders.map(({ medication }) => medication?.code)).toEqual([
        RX_MEDICINES.senna.code,
      ]);
    });
  });

  test.describe("as staff", () => {
    test.use({ storageState: "tests/.auth/staff.json" });

    test("staff sees the encounter's medicines on the Active sub-tab", async ({
      page,
    }) => {
      await test.step("Open the Active sub-tab", async () => {
        await page.goto(`${encounterUrl}/medicines`);
        await page.getByRole("tab", { name: "Active", exact: true }).click();
      });

      await test.step("Staff sees the encounter's medicine", async () => {
        await expect(
          page
            .getByRole("tabpanel", { name: "Active" })
            .getByRole("row")
            .filter({ hasText: RX_MEDICINES.senna.display }),
        ).toBeVisible();
      });
    });

    test("staff sees each prescription's medicines", async ({ page }) => {
      test.fixme(
        true,
        'Staff\'s prescription cards never load: the list is allowed but GET /medication/prescription/<id>/ answers 403 "Access Denied to prescription" (care medication_request_prescription.py authorize_retrieve needs can_view_encounter_obj), and the card has no error state (src/components/Medicine/EncounterPrescriptions.tsx:127-136)',
      );
      await openMedications(page, encounterUrl);
      const [card] = await loadedPrescriptionCards(page, 1);
      expectCardToContain(card, RX_MEDICINES.senna.display);
    });

    test("staff gets no Create, Edit or Medication quick action", async ({
      page,
    }) => {
      test.fixme(
        true,
        "Staff is offered Create and the Medication quick action, which the server then refuses; canWriteClinicalData checks no write permission (src/pages/Encounters/utils/EncounterProvider.tsx:164-188)",
      );
      await openMedications(page, encounterUrl);
      const panel = prescriptionsPanel(page);
      await expect(panel.getByRole("link", { name: "Create" })).toHaveCount(0);
      await expect(panel.getByRole("link", { name: "Edit" })).toHaveCount(0);
      await page.goto(`${encounterUrl}/updates`);
      await expect(
        page.getByText("In Progress", { exact: true }),
      ).toBeVisible();
      await expect(medicationQuickAction(page)).toHaveCount(0);
    });
  });
});
