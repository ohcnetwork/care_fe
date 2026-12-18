import { expect, test, type Page } from "@playwright/test";
import { subDays } from "date-fns";
import { createTestEncounter } from "tests/helper/encounter";
import { createTestPatient } from "tests/helper/patient";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

// Facility staff reach a patient only through an open encounter, so once it
// closes the backend refuses `encounter/?patient=` with "User cannot access
// patient". The admin keeps access, so these tests refuse it themselves.
const ACCESS_ERROR = "User cannot access patient";

function refusePatientScopedEncounters(page: Page, patientId: string) {
  return page.route(
    (url) =>
      url.pathname === "/api/v1/encounter/" &&
      url.searchParams.get("patient") === patientId,
    (route) => route.fulfill({ status: 403, json: { detail: ACCESS_ERROR } }),
  );
}

function waitForFacilityScopedHistory(
  page: Page,
  facilityId: string,
  patientId: string,
) {
  return page.waitForResponse((response) => {
    const url = new URL(response.url());
    return (
      url.pathname === "/api/v1/encounter/" &&
      url.searchParams.get("patient_filter") === patientId &&
      url.searchParams.get("facility") === facilityId &&
      response.ok()
    );
  });
}

// Records every toast's text, so one that closes before an assertion still counts.
async function recordToasts(page: Page) {
  await page.addInitScript(() => {
    const seen: string[] = [];
    (window as unknown as { __e2eToasts: string[] }).__e2eToasts = seen;
    new MutationObserver(() => {
      for (const toast of document.querySelectorAll("li[data-sonner-toast]")) {
        const text = toast.textContent ?? "";
        if (!seen.includes(text)) seen.push(text);
      }
    }).observe(document, { childList: true, subtree: true });
  });
  return () =>
    page.evaluate(
      () => (window as unknown as { __e2eToasts: string[] }).__e2eToasts,
    );
}

const encounterHistory = (page: Page) =>
  page.getByRole("button", { name: /^Encounter History/ });

test.describe("Encounter history after the encounter closes", () => {
  test("completing the encounter shows no access error", async ({ page }) => {
    const facilityId = getFacilityId();
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId);
    const shownToasts = await recordToasts(page);
    await page.goto(
      `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/updates`,
    );
    await expect(encounterHistory(page)).toContainText("1");

    await refusePatientScopedEncounters(page, patientId);
    const refused = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return (
        url.pathname === "/api/v1/encounter/" &&
        url.searchParams.get("patient") === patientId &&
        response.status() === 403
      );
    });
    const facilityScoped = waitForFacilityScopedHistory(
      page,
      facilityId,
      patientId,
    );

    await page.getByRole("tab", { name: "Actions", exact: true }).click();
    await page
      .getByRole("tabpanel", { name: "Actions", exact: true })
      .getByRole("button", { name: "Mark as Completed" })
      .click();
    await page
      .getByRole("alertdialog", { name: "Mark as Complete" })
      .getByRole("button", { name: /^Mark as Complete/ })
      .click();
    await expect(
      page.getByText("Encounter Completed", { exact: true }),
    ).toBeVisible();

    // The history refetches before the page has the completed status, so the
    // backend refuses it once; it then reads the history through the facility.
    await refused;
    await facilityScoped;
    await expect(encounterHistory(page)).toContainText("1");
    await encounterHistory(page).click();
    await expect(page.getByText("No encounters found")).toBeVisible();

    const toasts = await shownToasts();
    expect(toasts).toContainEqual(
      expect.stringContaining("Encounter Completed"),
    );
    expect(toasts).not.toContainEqual(expect.stringContaining(ACCESS_ERROR));
  });

  for (const [status, label] of [
    ["cancelled", "cancelled"],
    ["discontinued", "discontinued"],
    ["entered_in_error", "entered in error"],
  ]) {
    test(`lists the history through the facility when the encounter is ${label}`, async ({
      page,
    }) => {
      const facilityId = getFacilityId();
      const patientId = await createTestPatient("Closed Encounter History");
      const encounterId = await createTestEncounter(facilityId, patientId, {
        status,
        period: {
          start: subDays(new Date(), 1).toISOString(),
          end: new Date().toISOString(),
        },
      });
      const shownToasts = await recordToasts(page);
      await refusePatientScopedEncounters(page, patientId);
      const facilityScoped = waitForFacilityScopedHistory(
        page,
        facilityId,
        patientId,
      );

      await page.goto(
        `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/updates`,
      );

      await facilityScoped;
      await expect(encounterHistory(page)).toContainText("1");
      expect(await shownToasts()).not.toContainEqual(
        expect.stringContaining(ACCESS_ERROR),
      );
    });
  }
});
