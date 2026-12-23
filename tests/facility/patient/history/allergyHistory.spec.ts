import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import { format } from "date-fns";
import {
  CLINICAL_VALUE_SETS,
  nthValueSetCoding,
  seedAllergy,
} from "tests/helper/clinicalRecords";
import {
  clinicalPanel,
  encounterPath,
  historyTab,
  panelItem,
  updatesUrl,
  visibleText,
} from "tests/helper/clinicalRecordsUi";
import {
  createTestEncounter,
  setEncounterStatus,
} from "tests/helper/encounter";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { apiRequest } from "tests/helper/roleUser";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Allergy history", () => {
  let facilityId: string;
  let patientId: string;
  let encounterId: string;

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    // Allergies are patient-wide, so every test gets its own patient.
    ({ patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId));
  });

  test("Allergies tab lists live allergies with badges, notes, reporter and Go to Encounter", async ({
    page,
  }) => {
    const live = await nthValueSetCoding(CLINICAL_VALUE_SETS.allergy, 0);
    const removed = await nthValueSetCoding(CLINICAL_VALUE_SETS.allergy, 1);
    const note = faker.lorem.sentence();
    const firstEncounterId = encounterId;
    let currentEncounterId = "";
    let patientName = "";
    let reporter = "";

    await test.step("Record a live and an entered-in-error allergy on an earlier encounter", async () => {
      await seedAllergy(patientId, firstEncounterId, {
        code: live,
        criticality: "high",
        verificationStatus: "unconfirmed",
        note,
      });
      await seedAllergy(patientId, firstEncounterId, {
        code: removed,
        verificationStatus: "entered_in_error",
      });
      await setEncounterStatus(firstEncounterId, "completed");
      currentEncounterId = await createTestEncounter(facilityId, patientId);
      patientName = (
        await apiRequest<{ name: string }>(`/api/v1/patient/${patientId}/`)
      ).name;
      const admin = await apiRequest<{ first_name: string; last_name: string }>(
        "/api/v1/users/getcurrentuser/",
      );
      reporter = `${admin.first_name} ${admin.last_name}`;
    });

    const tab = historyTab(page, "Allergies");
    const openHistory = async () => {
      const panel = clinicalPanel(page, "Allergies");
      await expect(panelItem(panel, live.display)).toBeVisible();
      await panel.getByRole("link", { name: "View History" }).click();
      await expect(page).toHaveURL(
        new RegExp(`/patient/${patientId}/history/allergies\\?sourceUrl=`),
      );
      await expect(visibleText(tab, live.display)).toBeVisible();
    };

    await test.step("View History opens the Allergies tab", async () => {
      await page.goto(
        `${encounterPath(facilityId, patientId, currentEncounterId)}/updates`,
      );
      await openHistory();
      await expect(
        page.getByRole("tab", { name: "Allergies", selected: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", {
          name: `${patientName}'s clinical history`,
        }),
      ).toBeVisible();
    });

    await test.step("The tab lists the live allergy by date, with its badges", async () => {
      const today = new Date();
      await expect(
        tab.getByRole("heading", { name: format(today, "yyyy"), level: 2 }),
      ).toBeVisible();
      await expect(
        tab.getByRole("heading", {
          name: format(today, "dd MMMM, yyyy"),
          level: 3,
        }),
      ).toBeVisible();
      await expect(visibleText(tab, "Active")).toBeVisible();
      await expect(visibleText(tab, "High")).toBeVisible();
      await expect(visibleText(tab, "Unconfirmed")).toBeVisible();
      await expect(tab.getByText(removed.display, { exact: true })).toHaveCount(
        0,
      );
    });

    await test.step("See Note shows the note; Hide note hides it", async () => {
      await tab.getByRole("button", { name: "More Actions, Has Note" }).click();
      await page.getByRole("menuitem", { name: "See Note" }).click();
      await expect(visibleText(tab, note)).toBeVisible();
      await tab
        .getByRole("button", { name: "Hide note" })
        .filter({ visible: true })
        .click();
      await expect(visibleText(tab, note)).toHaveCount(0);
    });

    await test.step("The menu names who reported the allergy", async () => {
      const trigger = tab.getByRole("button", {
        name: "More Actions, Has Note",
      });
      await trigger.click();
      const menu = page.getByRole("menu");
      await expect(menu.getByText("Reported by:")).toBeVisible();
      await expect(menu.getByText(reporter, { exact: true })).toBeVisible();
      await trigger.click();
      await expect(menu).toHaveCount(0);
    });

    await test.step("Back to Encounter returns to the encounter", async () => {
      await page.getByRole("button", { name: "Back to Encounter" }).click();
      await expect(page).toHaveURL(updatesUrl(currentEncounterId));
    });

    await test.step("Go to Encounter opens the encounter that recorded it", async () => {
      await openHistory();
      await tab.getByRole("button", { name: "More Actions, Has Note" }).click();
      await page.getByRole("menuitem", { name: "Go to Encounter" }).click();
      await expect(page).toHaveURL(updatesUrl(firstEncounterId));
      await expect(
        page.getByRole("button", { name: "Status History: Completed" }),
      ).toBeVisible();
      await expect(
        panelItem(clinicalPanel(page, "Allergies"), live.display),
      ).toBeVisible();
    });
  });

  test("Allergies tab shows the empty state for a patient with no allergies", async ({
    page,
  }) => {
    await test.step("The encounter Overview has no Allergies panel", async () => {
      const allergies = page.waitForResponse((response) => {
        const url = new URL(response.url());
        return (
          url.pathname ===
            `/api/v1/patient/${patientId}/allergy_intolerance/` &&
          url.searchParams.get("exclude_verification_status") ===
            "entered_in_error"
        );
      });
      await page.goto(
        `${encounterPath(facilityId, patientId, encounterId)}/updates`,
      );
      expect((await (await allergies).json()).count).toBe(0);
      await expect(
        page
          .getByRole("region", { name: "Quick Actions" })
          .getByRole("link", { name: "Add Allergy", exact: true }),
      ).toBeVisible();
      await expect(clinicalPanel(page, "Allergies")).toHaveCount(0);
    });

    await test.step("The Allergies tab says no allergies were recorded", async () => {
      await page.goto(
        `/facility/${facilityId}/patient/${patientId}/history/allergies`,
      );
      const tab = historyTab(page, "Allergies");
      await expect(
        tab.getByText("No Allergies", { exact: true }),
      ).toBeVisible();
      await expect(
        tab.getByText("No Allergies have been recorded", { exact: true }),
      ).toBeVisible();
    });
  });
});
