import { expect, type Page, test } from "@playwright/test";
import { createTestEncounter } from "tests/helper/encounter";
import { createTestPatient } from "tests/helper/patient";
import {
  apiRequest,
  createRoleUser,
  facilityOrganizationIdByName,
  newSignedInPage,
} from "tests/helper/roleUser";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

// Find an encounter (flows/clinical/encounter/find-an-encounter): what the
// cards and the List view of the facility's encounter list show, how they
// open the encounter or Patient Home, and that the list holds only the
// encounters the user can list.

const listUrl = (patientId: string) =>
  `/facility/${getFacilityId()}/encounters/patients/all?patient_filter=${patientId}`;

const cards = (page: Page) => page.locator('[data-cy="encounter-card"]');
const rows = (page: Page) => page.locator('[data-cy="encounter-row"]');

test.describe("Encounter list content", () => {
  test("cards and list rows show location and practitioner fallbacks and open the encounter", async ({
    page,
  }) => {
    const facilityId = getFacilityId();
    const patientId = await createTestPatient("Encounter List");
    const ids: Record<string, string> = {};
    for (const encounterClass of ["imp", "amb", "emer"] as const) {
      ids[encounterClass] = await createTestEncounter(facilityId, patientId, {
        encounterClass,
      });
    }
    const { patient } = await apiRequest<{ patient: { name: string } }>(
      `/api/v1/encounter/${ids.amb}/`,
    );

    await test.step("Cards say what is not assigned yet", async () => {
      await page.goto(listUrl(patientId));
      await expect(cards(page)).toHaveCount(3);
      for (const [label, noLocation] of [
        ["Inpatient", "No bed"],
        ["Ambulatory", "No room"],
        ["Emergency", "No location"],
      ]) {
        const card = cards(page).filter({ hasText: label });
        await expect(card).toHaveCount(1);
        await expect(card).toContainText(patient.name);
        await expect(card).toContainText("In Progress");
        await expect(card.getByText(noLocation, { exact: true })).toBeVisible();
        await expect(
          card.getByText("No practitioner", { exact: true }),
        ).toBeVisible();
      }
    });

    await test.step("View Encounter on a card opens its Overview", async () => {
      await cards(page)
        .filter({ hasText: "Ambulatory" })
        .getByRole("link", { name: "View Encounter" })
        .click();
      await expect(page).toHaveURL(
        (url) =>
          url.pathname ===
          `/facility/${facilityId}/patient/${patientId}/encounter/${ids.amb}/updates`,
      );
      await expect(
        page.getByRole("tab", { name: "Overview", exact: true }),
      ).toHaveAttribute("aria-selected", "true");
    });

    await test.step("The List view shows the same encounters as rows", async () => {
      await page.goto(listUrl(patientId));
      await page.getByRole("tab", { name: "List", exact: true }).click();
      await expect(rows(page)).toHaveCount(3);
      const row = rows(page).filter({ hasText: "Emergency" });
      await expect(row).toContainText(patient.name);
      // An empty location and practitioner read as "Not assigned".
      await expect(
        row
          .getByText("Not assigned", { exact: true })
          .filter({ visible: true }),
      ).toHaveCount(2);
    });

    await test.step("A row opens the encounter", async () => {
      // Click an empty part of the row (the location cell). The name, the
      // time and the tags sit above the row's link for their own tooltips.
      const row = rows(page).filter({ hasText: "Emergency" });
      const rowBox = (await row.boundingBox())!;
      const cellBox = (await row
        .getByRole("cell")
        .filter({ hasText: "Not assigned" })
        .filter({ visible: true })
        .first()
        .boundingBox())!;
      await row.click({
        position: { x: cellBox.x - rowBox.x + 4, y: rowBox.height / 2 },
      });
      await expect(page).toHaveURL(
        (url) =>
          url.pathname ===
          `/facility/${facilityId}/patient/${patientId}/encounter/${ids.emer}/updates`,
      );
      await expect(
        page.getByRole("tab", { name: "Overview", exact: true }),
      ).toBeVisible();
    });

    await test.step("The patient's name in a row opens Patient Home", async () => {
      await page.goto(listUrl(patientId));
      // The view chosen last is kept.
      await expect(rows(page)).toHaveCount(3);
      await rows(page)
        .filter({ hasText: "Inpatient" })
        .getByRole("link", { name: patient.name, exact: true })
        .click();
      await expect(page).toHaveURL(
        (url) => url.pathname === `/facility/${facilityId}/patients/home`,
      );
      await expect(
        page.getByRole("button", { name: "Create Encounter" }),
      ).toBeVisible();
      await expect(
        page
          .getByText(patient.name, { exact: true })
          .filter({ visible: true })
          .first(),
      ).toBeVisible();
    });
  });

  test("lists only the encounters of the user's departments", async ({
    page,
    browser,
  }) => {
    const facilityId = getFacilityId();
    const generalMedicine =
      await facilityOrganizationIdByName("General Medicine");
    const emergency = await facilityOrganizationIdByName("Emergency");
    const patientId = await createTestPatient("Encounter List Scope");
    await createTestEncounter(facilityId, patientId, {
      encounterClass: "amb",
      organizations: [generalMedicine],
    });
    await createTestEncounter(facilityId, patientId, {
      encounterClass: "imp",
      organizations: [emergency],
    });
    const nurse = await createRoleUser({
      role: "Nurse",
      facilityOrganizationId: generalMedicine,
    });

    await test.step("The admin lists both encounters", async () => {
      await page.goto(listUrl(patientId));
      await expect(cards(page)).toHaveCount(2);
    });

    await test.step("A nurse of General Medicine lists only its encounter", async () => {
      const { context, page: nursePage } = await newSignedInPage(
        browser,
        nurse,
      );
      try {
        await nursePage.goto(listUrl(patientId));
        await expect(
          cards(nursePage).filter({ hasText: "Ambulatory" }),
        ).toHaveCount(1);
        await expect(cards(nursePage)).toHaveCount(1);
        await expect(
          cards(nursePage).filter({ hasText: "Inpatient" }),
        ).toHaveCount(0);
      } finally {
        await context.close();
      }
    });
  });
});
