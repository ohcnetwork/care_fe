import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import {
  dischargeDispositionCombobox,
  encounterStatusCombobox,
} from "tests/facility/patient/encounter/encounterFormHelpers";
import {
  createLifecycleEncounter,
  editEncounterLink,
  encounterAction,
  encounterDates,
  encounterRegion,
  getEncounter,
  openEncounter,
  openEncounterActions,
  openEncounterForm,
  saveChangesButton,
  sidePanelTab,
  statusBadge,
} from "tests/facility/patient/encounter/encounterLifecycle";
import { setEncounterStatus } from "tests/helper/encounter";
import { submitAndExpectSuccess } from "tests/helper/questionnaire";

test.use({ storageState: "tests/.auth/user.json" });

// Discharge a patient (flows/clinical/encounter/discharge-patient): the
// discharge form, the Discharge Details panel, and undoing a discharge.

const dischargeDetails = (page: Page) =>
  page.getByRole("region", { name: "Discharge Details", exact: true });

const actionsPanel = (page: Page) =>
  page.getByRole("tabpanel", { name: "Actions", exact: true });

const panelValue = (page: Page, label: string) =>
  dischargeDetails(page).getByText(label, { exact: true }).locator("..");

test.describe("Discharge a patient", () => {
  test("requires a discharge disposition", async ({ page }) => {
    const encounter = await createLifecycleEncounter({ encounterClass: "imp" });
    await openEncounter(page, encounter);
    await openEncounterForm(page);

    await test.step("Mark for discharge shows the discharge fields", async () => {
      await page.getByRole("button", { name: "Mark for discharge" }).click();
      await expect(encounterStatusCombobox(page)).toHaveText("Discharged");
      await expect(
        page.getByRole("button", { name: "Mark for discharge" }),
      ).toHaveCount(0);
      await expect(dischargeDispositionCombobox(page)).toHaveText(
        "Select discharge disposition",
      );
      await expect(
        page.getByText("Discharge Date and Time", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByPlaceholder("Enter the discharge summary advice"),
      ).toBeVisible();
    });

    await test.step("Saving without a disposition is refused", async () => {
      await saveChangesButton(page).click();
      // The message shows under the Encounter question.
      await expect(
        page.getByRole("alert").filter({ hasText: "This field is required" }),
      ).toBeVisible();
      await expect(page).toHaveURL(/\/questionnaire\/encounter/);
      const saved = await getEncounter(encounter.encounterId);
      expect(saved.status).toBe("in_progress");
      expect(saved.period.end ?? null).toBeNull();
    });
  });

  test("the Discharge Details panel shows the discharge and the encounter stays open", async ({
    page,
  }) => {
    const encounter = await createLifecycleEncounter({ encounterClass: "imp" });
    const advice = faker.lorem.sentence();

    await test.step("The side panel's Mark for discharge opens the form", async () => {
      await openEncounter(page, encounter);
      await expect(dischargeDetails(page)).toContainText("Not Discharged");
      await sidePanelTab(page, "Actions").click();
      await actionsPanel(page)
        .getByRole("button", { name: "Mark for discharge", exact: true })
        .click();
      await expect(page).toHaveURL(
        /questionnaire\/encounter\?toDischarge=true/,
      );
      await expect(encounterStatusCombobox(page)).toHaveText("Discharged");
    });

    await test.step("Choose the disposition, enter advice and save", async () => {
      await dischargeDispositionCombobox(page).click();
      await page
        .getByRole("option", {
          name: "Other health care facility",
          exact: true,
        })
        .click();
      await page
        .getByPlaceholder("Enter the discharge summary advice")
        .fill(advice);
      await submitAndExpectSuccess(page);
      await expect(page).toHaveURL((url) => url.pathname.endsWith("/updates"));
    });

    await test.step("The details bar and the Discharge Details panel show the discharge", async () => {
      await expect(statusBadge(page)).toHaveAccessibleName(
        "Status History: Discharged",
      );
      await expect(encounterDates(page)).not.toContainText("Ongoing");
      await expect(
        dischargeDetails(page).getByText("Discharged", { exact: true }),
      ).toBeVisible();
      await expect(panelValue(page, "Discharge Date and Time:")).toContainText(
        /\d{2} [A-Z][a-z]{2} \d{4},/,
      );
      await expect(panelValue(page, "Discharge Disposition:")).toContainText(
        "Other health care facility",
      );
      await dischargeDetails(page)
        .getByRole("button", { name: "Discharge Summary Advice" })
        .click();
      const adviceDialog = page.getByRole("dialog", {
        name: "Discharge Summary Advice",
      });
      await expect(adviceDialog).toContainText(advice);
      await page.keyboard.press("Escape");
      await expect(adviceDialog).toBeHidden();
    });

    await test.step("The encounter stays open and now completes", async () => {
      await expect(editEncounterLink(page)).toBeVisible();
      await expect(
        encounterRegion(page).getByRole("button", {
          name: "Complete",
          exact: true,
        }),
      ).toBeVisible();
      await sidePanelTab(page, "Actions").click();
      await expect(
        actionsPanel(page).getByRole("button", {
          name: "Mark as Completed",
          exact: true,
        }),
      ).toBeVisible();
      const saved = await getEncounter(encounter.encounterId);
      expect(saved.status).toBe("discharged");
      expect(saved.period.end).toBeTruthy();
      expect(saved.hospitalization?.discharge_disposition).toBe("other_hcf");
      expect(saved.discharge_summary_advice).toBe(advice);
    });

    await test.step("Clearing the advice removes it", async () => {
      await openEncounterForm(page);
      const adviceField = page.getByPlaceholder(
        "Enter the discharge summary advice",
      );
      await expect(adviceField).toHaveValue(advice);
      await adviceField.clear();
      await submitAndExpectSuccess(page);
      await sidePanelTab(page, "Details").click();
      await dischargeDetails(page)
        .getByRole("button", { name: "Discharge Summary Advice" })
        .click();
      await expect(
        page.getByRole("dialog", { name: "Discharge Summary Advice" }),
      ).toContainText("No Discharge Summary Advice");
      await page.keyboard.press("Escape");
      expect(
        (await getEncounter(encounter.encounterId)).discharge_summary_advice ??
          null,
      ).toBeNull();
    });
  });

  test("In Progress undoes the discharge and clears its date", async ({
    page,
  }) => {
    const encounter = await createLifecycleEncounter({ encounterClass: "imp" });
    await setEncounterStatus(encounter.encounterId, "discharged");

    await test.step("The discharged encounter shows its discharge date", async () => {
      await openEncounter(page, encounter);
      await expect(statusBadge(page)).toHaveAccessibleName(
        "Status History: Discharged",
      );
      await expect(encounterDates(page)).not.toContainText("Ongoing");
    });

    await test.step("Set the status back to In Progress", async () => {
      await openEncounterForm(page);
      await encounterStatusCombobox(page).click();
      await page
        .getByRole("option", { name: "In Progress", exact: true })
        .click();
      await expect(
        page.getByText("Discharge Date and Time", { exact: true }),
      ).toHaveCount(0);
      await submitAndExpectSuccess(page);
    });

    await test.step("The encounter is in progress again, with no discharge date", async () => {
      await expect(statusBadge(page)).toHaveAccessibleName(
        "Status History: In Progress",
      );
      await expect(encounterDates(page)).toContainText("Ongoing");
      await expect(
        encounterRegion(page).getByRole("button", {
          name: "Mark for discharge",
          exact: true,
        }),
      ).toBeVisible();
      const saved = await getEncounter(encounter.encounterId);
      expect(saved.status).toBe("in_progress");
      expect(saved.period.end ?? null).toBeNull();
    });
  });

  test("after the discharge is undone, Discharge Details no longer shows it", async ({
    page,
  }) => {
    test.fixme(
      true,
      'Expected "Not Discharged" once the status is back to In Progress; the panel still shows the Discharged badge because it looks for "discharged" anywhere in the status history (src/pages/Encounters/tabs/overview/summary-panel-details-tab/discharge-summary.tsx:36-38).',
    );
    const encounter = await createLifecycleEncounter({ encounterClass: "imp" });
    await setEncounterStatus(encounter.encounterId, "discharged");
    await setEncounterStatus(encounter.encounterId, "in_progress", {
      period: {
        start: (await getEncounter(encounter.encounterId)).period.start,
      },
    });

    await openEncounter(page, encounter);
    await expect(statusBadge(page)).toHaveAccessibleName(
      "Status History: In Progress",
    );
    await expect(dischargeDetails(page)).toContainText("Not Discharged");
    await expect(
      dischargeDetails(page).getByText("Discharged", { exact: true }),
    ).toHaveCount(0);
  });

  for (const { encounterClass, label } of [
    { encounterClass: "obsenc", label: "Observation" },
    { encounterClass: "emer", label: "Emergency" },
  ] as const) {
    test(`an ${label} encounter is discharged only from the encounter form`, async ({
      page,
    }) => {
      const encounter = await createLifecycleEncounter({ encounterClass });

      await test.step("The side panel and Encounter Actions offer Mark as Completed", async () => {
        await openEncounter(page, encounter);
        await sidePanelTab(page, "Actions").click();
        await expect(
          actionsPanel(page).getByRole("button", {
            name: "Mark as Completed",
            exact: true,
          }),
        ).toBeVisible();
        await expect(
          actionsPanel(page).getByRole("button", {
            name: "Mark for discharge",
          }),
        ).toHaveCount(0);
        const actions = await openEncounterActions(page);
        await expect(
          encounterAction(actions, "Mark as Completed"),
        ).toBeVisible();
        await expect(
          encounterAction(actions, "Mark for discharge"),
        ).toHaveCount(0);
        await page.keyboard.press("Escape");
      });

      await test.step("The form discharges the patient", async () => {
        await openEncounterForm(page);
        await page.getByRole("button", { name: "Mark for discharge" }).click();
        await dischargeDispositionCombobox(page).click();
        await page.getByRole("option", { name: "Home", exact: true }).click();
        await submitAndExpectSuccess(page);
        await expect(statusBadge(page)).toHaveAccessibleName(
          "Status History: Discharged",
        );
        await expect(panelValue(page, "Discharge Disposition:")).toContainText(
          "Home",
        );
        expect((await getEncounter(encounter.encounterId)).status).toBe(
          "discharged",
        );
      });
    });
  }
});
