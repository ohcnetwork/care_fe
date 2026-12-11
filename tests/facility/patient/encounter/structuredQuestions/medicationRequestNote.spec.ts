import { expect, test } from "@playwright/test";
import { addMedicationFromCatalog } from "tests/helper/medicationRequest";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

/**
 * A medicine's note field shows only while its row is active, unless a note
 * is typed: then the note stays, as a line of its row.
 */
test.describe("Medication request notes", () => {
  test.beforeEach(async ({ page }) => {
    const facilityId = getFacilityId();
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId);
    await page.goto(
      `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/questionnaire/medication_request`,
    );
  });

  test("an empty note shows only in the active row", async ({ page }) => {
    const a = await addMedicationFromCatalog(page, "Senna 15 mg");
    const noteA = page.getByRole("textbox", { name: `Note, ${a}` });
    await expect(noteA).toBeVisible();
    await page.keyboard.press("Escape");

    const b = await addMedicationFromCatalog(page, "Doxepin 3 mg");
    const noteB = page.getByRole("textbox", { name: `Note, ${b}` });
    await expect(noteB).toBeVisible();
    await expect(noteA).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(noteB).toHaveCount(0);

    // Tab from the row's last button reaches its note.
    await page
      .getByRole("button", { name: `Medication actions, ${b}` })
      .focus();
    await page.keyboard.press("Tab");
    await expect(noteB).toBeFocused();
  });

  test("a click below a closing note still lands", async ({ page }) => {
    const a = await addMedicationFromCatalog(page, "Senna 15 mg");
    await page.keyboard.press("Escape");
    const b = await addMedicationFromCatalog(page, "Doxepin 3 mg");
    await page.keyboard.press("Escape");

    const noteA = page.getByRole("textbox", { name: `Note, ${a}` });
    await page.getByRole("combobox", { name: `Dose, ${a}` }).focus();
    await noteA.click();
    // A's note closes as B's button is pressed, moving it up.
    await page.getByRole("button", { name: `More options, ${b}` }).click();
    await expect(page.getByRole("dialog", { name: b })).toBeVisible();
    await expect(noteA).toHaveCount(0);
  });

  test("a typed note stays, and goes once emptied", async ({ page }) => {
    const a = await addMedicationFromCatalog(page, "Senna 15 mg");
    await page.keyboard.press("Escape");
    const b = await addMedicationFromCatalog(page, "Doxepin 3 mg");
    await page.keyboard.press("Escape");

    const noteA = page.getByRole("textbox", { name: `Note, ${a}` });
    const elsewhere = page.getByRole("button", { name: `More options, ${b}` });
    await page.getByRole("combobox", { name: `Dose, ${a}` }).focus();
    await noteA.fill("Take after food");
    await elsewhere.focus();

    const preview = page.getByRole("button", {
      name: new RegExp(`Edit note, ${a}$`),
    });
    await expect(preview).toContainText("Take after food");
    await preview.click();
    await expect(noteA).toBeFocused();
    await noteA.fill("");
    await elsewhere.focus();
    await expect(noteA).toHaveCount(0);
    await expect(preview).toHaveCount(0);
  });
});
