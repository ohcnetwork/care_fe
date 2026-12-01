import { expect, test, type Page } from "@playwright/test";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { adminApiHeaders, apiBaseUrl } from "tests/helper/questionnaireV2";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

// The gear on an encounter card (EncounterActions) completes an active
// encounter, as Mark as Complete does on the encounter page.

async function openPatientHome(page: Page, patientId: string) {
  const response = await fetch(`${apiBaseUrl()}/api/v1/patient/${patientId}/`, {
    headers: adminApiHeaders(),
  });
  expect(response.ok).toBe(true);
  const patient = (await response.json()) as {
    phone_number: string;
    date_of_birth: string;
  };
  const search = new URLSearchParams({
    phone_number: patient.phone_number,
    year_of_birth: patient.date_of_birth.slice(0, 4),
    partial_id: patientId.slice(0, 5),
  });
  await page.goto(`/facility/${getFacilityId()}/patients/home?${search}`);
}

async function getEncounterStatus(encounterId: string) {
  const response = await fetch(
    `${apiBaseUrl()}/api/v1/encounter/${encounterId}/`,
    { headers: adminApiHeaders() },
  );
  expect(response.ok).toBe(true);
  return ((await response.json()) as { status: string }).status;
}

test.describe("Complete an encounter from its card", () => {
  test("completes an active encounter from patient home", async ({ page }) => {
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(getFacilityId());
    await openPatientHome(page, patientId);

    await page.getByRole("button", { name: "Encounter Actions" }).click();
    await page.getByRole("menuitem", { name: "Complete Encounter" }).click();

    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText(
      "Are you sure you would like to mark this encounter as complete?",
    );
    await dialog.getByRole("button", { name: "Mark as Complete" }).click();

    await expectToast(page, "Encounter Completed");
    await expect.poll(() => getEncounterStatus(encounterId)).toBe("completed");
    // The Active list refreshes without the completed encounter.
    await expect(
      page.getByRole("button", { name: "Encounter Actions" }),
    ).toHaveCount(0);
  });

  test("shows the encounter completed when the list cannot refetch", async ({
    page,
  }) => {
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(getFacilityId());
    await openPatientHome(page, patientId);

    await page.getByRole("button", { name: "Encounter Actions" }).click();
    await page.getByRole("menuitem", { name: "Complete Encounter" }).click();

    // Enter confirms: the dialog opens on Mark as Complete, not on Cancel.
    const confirm = page
      .getByRole("alertdialog")
      .getByRole("button", { name: /^Mark as Complete/ });
    await expect(confirm).toBeFocused();

    // A user whose access to the patient came through this encounter loses
    // it once the encounter closes, so the list's refetch is refused.
    await page.route(
      (url) =>
        url.pathname === "/api/v1/encounter/" &&
        url.searchParams.get("patient") === patientId,
      (route) =>
        route.fulfill({
          status: 403,
          json: { detail: "User cannot access patient" },
        }),
    );
    await page.keyboard.press("Enter");

    await expectToast(page, "Encounter Completed");
    await expect.poll(() => getEncounterStatus(encounterId)).toBe("completed");
    const badge = (text: string) =>
      page.locator('[data-slot="badge"]').filter({ hasText: text });
    await expect(badge("Completed")).toBeVisible();
    await expect(badge("In Progress")).toHaveCount(0);
  });

  test("sends an inpatient encounter to the discharge form", async ({
    page,
  }) => {
    const { patientId, encounterId } = await createQuestionnaireEncounter(
      getFacilityId(),
      { encounterClass: "imp" },
    );
    await openPatientHome(page, patientId);

    await page.getByRole("button", { name: "Encounter Actions" }).click();
    await expect(
      page.getByRole("menuitem", { name: "Complete Encounter" }),
    ).toHaveCount(0);
    await page.getByRole("menuitem", { name: "Mark for discharge" }).click();

    await expect(page).toHaveURL(
      new RegExp(
        `/encounter/${encounterId}/questionnaire/encounter\\?toDischarge=true`,
      ),
    );
    expect(await getEncounterStatus(encounterId)).toBe("in_progress");
  });
});
