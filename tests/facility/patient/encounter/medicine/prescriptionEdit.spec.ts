import { faker } from "@faker-js/faker";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { prescribeViaApi } from "tests/helper/medication";
import {
  createQuestionnaireEncounter,
  submitAndExpectSuccess,
} from "tests/helper/questionnaire";
import { getFacilityId } from "tests/support/facilityId";

import {
  expectCardNotToContain,
  expectCardToContain,
  listEncounterOrders,
  loadedPrescriptionCards,
  openMedications,
  prescriptionsPanel,
  RX_MEDICINES,
} from "./prescriptionHelpers";

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Edit Patient Prescription", () => {
  let facilityId: string;
  let patientId: string;
  let encounterId: string;
  let encounterUrl: string;
  let prescriptionId: string;
  let sennaNote: string;

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    ({ patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId));
    encounterUrl = `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}`;
    // One prescription with two medicines and no prescription note.
    const rx = `E2E-${faker.string.alphanumeric(12)}`;
    sennaNote = `After food ${faker.string.alphanumeric(6)}`;
    ({ prescriptionId } = await prescribeViaApi({
      patientId,
      encounterId,
      medication: RX_MEDICINES.senna,
      frequency: "BID",
      note: sennaNote,
      prescription: { alternateIdentifier: rx },
    }));
    await prescribeViaApi({
      patientId,
      encounterId,
      medication: RX_MEDICINES.zinc,
      prescription: { alternateIdentifier: rx },
    });
  });

  /** Opens the prescription's Edit form from its card. */
  async function openEdit(page: Page) {
    await openMedications(page, encounterUrl);
    await loadedPrescriptionCards(page, 1);
    await prescriptionsPanel(page)
      .getByRole("link", { name: "Edit", exact: true })
      .click();
    await expect(page).toHaveURL(
      new RegExp(
        `/encounter/${encounterId}/questionnaire/medication_request\\?prescription=${prescriptionId}$`,
      ),
    );
    await expect(medicineRow(page, RX_MEDICINES.zinc.display)).toBeVisible();
  }

  /**
   * A medicine's row in the form: the innermost element with the medicine
   * and its actions menu, but not the other medicine.
   */
  function medicineRow(page: Page, name: string): Locator {
    const other = [RX_MEDICINES.senna.display, RX_MEDICINES.zinc.display].find(
      (medicine) => medicine !== name,
    )!;
    return page
      .locator("div")
      .filter({ has: page.getByText(name, { exact: true }) })
      .filter({ hasNot: page.getByText(other, { exact: true }) })
      .filter({
        has: page.getByRole("button", { name: "Medication actions" }),
      })
      .last();
  }

  /** Returns to the Medications tab after a save, which lands on Overview. */
  async function backToPrescriptions(page: Page) {
    await expect(page).toHaveURL(
      new RegExp(`/encounter/${encounterId}/updates`),
    );
    await openMedications(page, encounterUrl);
  }

  test("Remove medication from patient prescription", async ({ page }) => {
    await openEdit(page);

    await test.step("Remove a medicine", async () => {
      await medicineRow(page, RX_MEDICINES.zinc.display)
        .getByRole("button", { name: "Medication actions" })
        .click();
      await page.getByRole("menuitem", { name: "Remove" }).click();
      const confirm = page.getByRole("alertdialog", {
        name: "Remove Medication",
      });
      await expect(confirm).toContainText(RX_MEDICINES.zinc.display);
      await confirm.getByRole("button", { name: "Remove" }).click();
      await submitAndExpectSuccess(page);
    });

    await test.step("The removed medicine is hidden from the prescription", async () => {
      await backToPrescriptions(page);
      const [card] = await loadedPrescriptionCards(page, 1);
      expectCardToContain(card, "(1 items)", RX_MEDICINES.senna.display);
      expectCardNotToContain(card, RX_MEDICINES.zinc.display);
    });

    await test.step("Show entered in error lists it struck through", async () => {
      const prescriptions = prescriptionsPanel(page);
      const showEnteredInError = page.getByRole("menuitem", {
        name: "Show entered in error (1)",
      });
      // The menu item and its count come from the prescription's own query,
      // which can still hold the list from before the removal when the cards
      // load. Reopen the menu until the refetch has landed.
      await expect(async () => {
        await page.keyboard.press("Escape");
        await expect(page.getByRole("menu")).toHaveCount(0);
        await prescriptions
          .getByRole("button", { name: "More Actions" })
          .click();
        await expect(showEnteredInError).toBeVisible({ timeout: 2000 });
      }).toPass({ timeout: 20_000 });
      await showEnteredInError.click();
      const zinc = prescriptions.getByText(RX_MEDICINES.zinc.display, {
        exact: true,
      });
      await expect(zinc).toBeVisible();
      await expect(zinc).toHaveCSS("text-decoration-line", "line-through");
      await expect(
        prescriptions.getByText("Entered in Error", { exact: true }),
      ).toBeVisible();
    });

    const orders = await listEncounterOrders(patientId, encounterId);
    const statusOf = (code: string) =>
      orders.find((order) => order.medication?.code === code)?.status;
    expect(statusOf(RX_MEDICINES.zinc.code)).toBe("entered_in_error");
    expect(statusOf(RX_MEDICINES.senna.code)).toBe("active");
  });

  test("only a saved medicine's note can change; the rest is read-only", async ({
    page,
  }) => {
    await openEdit(page);
    const senna = medicineRow(page, RX_MEDICINES.senna.display);
    const newNote = `Before bed ${faker.string.alphanumeric(6)}`;

    await test.step("Saved fields and the prescription note are read-only", async () => {
      await expect(
        senna.getByRole("combobox", { name: "Enter a number..." }),
      ).toBeDisabled();
      await expect(
        senna.getByRole("combobox", { name: "1-0-1 (Twice a day)" }),
      ).toBeDisabled();
      await expect(
        senna.getByRole("textbox", { name: "Duration" }),
      ).toBeDisabled();
      await expect(
        senna.getByRole("button", { name: "Configure dose range" }),
      ).toBeDisabled();
      await expect(
        senna.getByRole("textbox", { name: "Enter additional notes" }),
      ).toHaveValue(sennaNote);
      await expect(page.getByText("No notes available")).toBeVisible();
    });

    await test.step("Nothing can be added to a saved prescription", async () => {
      await expect(
        page.getByRole("button", { name: "Medication History" }),
      ).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: /^Templates/ }),
      ).toHaveCount(0);
      await expect(
        page
          .getByRole("combobox")
          .filter({ hasText: /Add (another )?Medication/ }),
      ).toHaveCount(0);
    });

    await test.step("Saving sends only the changed medicine", async () => {
      await senna
        .getByRole("textbox", { name: "Enter additional notes" })
        .fill(newNote);
      const batch = page.waitForRequest(
        (request) =>
          request.url().includes("/api/v1/batch_requests/") &&
          request.method() === "POST",
      );
      await submitAndExpectSuccess(page);
      const { requests } = JSON.parse((await batch).postData() ?? "{}") as {
        requests: {
          url: string;
          body: {
            datapoints?: { note?: string; medication?: { code: string } }[];
          };
        }[];
      };
      const upsert = requests.find(({ url }) =>
        url.includes("/medication/request/upsert/"),
      );
      expect(upsert?.body.datapoints).toHaveLength(1);
      expect(upsert?.body.datapoints?.[0].medication?.code).toBe(
        RX_MEDICINES.senna.code,
      );
      expect(upsert?.body.datapoints?.[0].note).toBe(newNote);
    });

    await test.step("The new note shows under the medicine", async () => {
      await backToPrescriptions(page);
      const [card] = await loadedPrescriptionCards(page, 1);
      expectCardToContain(
        card,
        `${RX_MEDICINES.senna.display} 1 tablets × 1-0-1 (Twice a day) × 1 day ${newNote}`,
        `${RX_MEDICINES.zinc.display} 1 tablets × QD (Once a day) × 1 day`,
      );
      expectCardNotToContain(card, sennaNote);
    });
  });
});
