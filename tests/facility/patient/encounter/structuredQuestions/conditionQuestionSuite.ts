import { faker } from "@faker-js/faker";
import { type Page, expect, test } from "@playwright/test";
import {
  BODY_SITES,
  changeBodySite,
  savedBodySite,
  setBodySite,
} from "tests/helper/conditionBodySite";
import {
  OTHER_CODE,
  addTypedCondition,
  savedConditionCode,
  setUncodedEntries,
  typedOption,
  uncodedTerm,
} from "tests/helper/conditionOtherCode";
import {
  CLINICAL_STATUSES,
  CONDITION_QUESTION,
  type ConditionKind,
  OPTION_DESCRIPTIONS,
  SEVERITIES,
  VERIFICATION_STATUSES,
  addField,
  afterNextFrames,
  conditionRow,
  expectRowActive,
  noteField,
  notePreview,
  openConditionForm,
  optionByLabel,
  pickCondition,
  pickConditionWithKeyboard,
  questionTitle,
  rowActions,
  rowField,
  searchCondition,
} from "tests/helper/conditionQuestion";
import {
  createQuestionnaireEncounter,
  submitAndExpectSuccess,
} from "tests/helper/questionnaire";
import { valueSetColumn } from "tests/helper/ui";
import { valueSetDisplays } from "tests/helper/valueSet";
import { getFacilityId } from "tests/support/facilityId";

const MOBILE = { width: 375, height: 812 };

/**
 * The Diagnosis and Symptom questions share one layout, so one suite covers
 * both: `diagnosis.spec.ts` and `symptom.spec.ts` each run it. Every test
 * gets a new patient and encounter, so the form starts empty.
 */
export function conditionQuestionSuite(kind: ConditionKind) {
  const copy = CONDITION_QUESTION[kind];

  test.describe(`${copy.title} question`, () => {
    let url: string;
    let ids: { patientId: string; encounterId: string };
    // Two codes from the question's value set.
    let first: string;
    let second: string;

    const openForm = (page: Page) => openConditionForm(page, kind, url, ids);
    const toast = (page: Page, text: string) =>
      page
        .getByRole("region", { name: "Notifications alt+T" })
        .getByRole("listitem")
        .filter({ hasText: text });

    // Saving terms as typed is off until the user turns it on.
    test.beforeAll(() => setUncodedEntries(true));

    test.beforeEach(async () => {
      const facilityId = getFacilityId();
      ids = await createQuestionnaireEncounter(facilityId);
      [first, second] = await valueSetDisplays(copy.valueSet, facilityId, 2);
      url = `/facility/${facilityId}/patient/${ids.patientId}/encounter/${ids.encounterId}/questionnaire/${copy.slug}`;
    });

    test("opens the add picker on an empty form, but not once rows are saved", async ({
      page,
    }) => {
      const search = addField(page, kind);

      await test.step("An empty form opens the picker in the add field", async () => {
        await openForm(page);
        await expect(search).toBeFocused();
        await expect(page.getByRole("listbox")).toBeVisible();
      });

      await test.step("Escape closes the list; typing opens it again", async () => {
        await page.keyboard.press("Escape");
        await expect(page.getByRole("listbox")).toBeHidden();
        await expect(search).toBeFocused();
        await expect(search).toHaveAttribute("aria-expanded", "false");
        await page.keyboard.type(first.slice(0, 4));
        await expect(page.getByRole("listbox")).toBeVisible();
      });

      await test.step("A form with saved rows leaves the picker closed", async () => {
        await pickCondition(page, kind, first);
        await submitAndExpectSuccess(page);
        await openForm(page);
        await expect(conditionRow(page, first)).toBeVisible();
        await afterNextFrames(page);
        await expect(page.getByRole("listbox")).toHaveCount(0);
        await expect(search).not.toBeFocused();
      });
    });

    test("doesn't open the add picker on mobile", async ({ page }) => {
      await page.setViewportSize(MOBILE);
      await openForm(page);
      await expect(
        page.getByRole("combobox").filter({ hasText: copy.addPlaceholder }),
      ).toBeVisible();
      await afterNextFrames(page);
      await expect(page.getByRole("dialog")).toHaveCount(0);
    });

    test("highlights a picked row and keeps focus in the add field", async ({
      page,
    }) => {
      await openForm(page);
      const search = addField(page, kind);

      await test.step("A click on an option adds the row and highlights it", async () => {
        await pickCondition(page, kind, first);
        await expect(conditionRow(page, first)).toBeVisible();
        await expect(page.getByRole("listbox")).toBeHidden();
        await expect(search).toBeFocused();
        // The body site picker no longer opens on its own.
        await expect(page.getByPlaceholder("Select Body Site")).toHaveCount(0);
        await expectRowActive(page, first, true);
      });

      await test.step("A click elsewhere ends the highlight", async () => {
        await questionTitle(page, kind).click();
        await expectRowActive(page, first, false);
      });

      await test.step("Enter adds the next row and moves the highlight to it", async () => {
        await pickConditionWithKeyboard(page, kind, second);
        await expect(conditionRow(page, second)).toBeVisible();
        await expect(search).toBeFocused();
        await expect(page.getByPlaceholder("Select Body Site")).toHaveCount(0);
        await expectRowActive(page, second, true);
        await expectRowActive(page, first, false);
      });

      await test.step("Tab out of the add field ends the highlight", async () => {
        await page.keyboard.press("Tab");
        await expect(search).not.toBeFocused();
        await expectRowActive(page, second, false);
      });

      await test.step("Removing a row and adding it again highlights it again", async () => {
        await rowActions(conditionRow(page, second)).click();
        await page.getByRole("menuitem", { name: copy.remove }).click();
        await expect(conditionRow(page, second)).toHaveCount(0);
        await search.click();
        await pickCondition(page, kind, second);
        await expect(search).toBeFocused();
        await expectRowActive(page, second, true);
        await expectRowActive(page, first, false);
      });
    });

    test("records every field and shows them in the history", async ({
      page,
    }) => {
      const status = faker.helpers.arrayElement(CLINICAL_STATUSES);
      const severity = faker.helpers.arrayElement(SEVERITIES);
      const verification = faker.helpers.arrayElement(VERIFICATION_STATUSES);
      const row = conditionRow(page, first);

      await test.step("Add a row with defaults", async () => {
        await openForm(page);
        await pickCondition(page, kind, first);
        await expect(rowField(row, "Status")).toContainText("Active");
        await expect(rowField(row, "Severity")).toContainText("Moderate");
        await expect(rowField(row, "Verification")).toContainText("Confirmed");
      });

      await test.step("Change status, severity and verification, and save", async () => {
        await rowField(row, "Status").click();
        await optionByLabel(page, status).click();
        await expect(rowField(row, "Status")).toContainText(status);

        await rowField(row, "Severity").click();
        await page.getByRole("option", { name: severity, exact: true }).click();
        await expect(rowField(row, "Severity")).toContainText(severity);

        await rowField(row, "Verification").click();
        await optionByLabel(page, verification).click();
        await expect(rowField(row, "Verification")).toContainText(verification);

        await submitAndExpectSuccess(page);
      });

      await test.step("The history shows the saved values", async () => {
        await openForm(page);
        await page
          .getByRole("button", { name: copy.historyButton, exact: true })
          .click();
        const historyRow = page
          .getByRole("dialog", { name: copy.historyDialog })
          .getByRole("row")
          .filter({ has: page.getByText(first, { exact: true }) });
        await expect(historyRow).toBeVisible();
        for (const value of [status, severity, verification]) {
          await expect(
            historyRow.getByText(value, { exact: true }),
          ).toBeVisible();
        }
      });
    });

    test("warns about a duplicate and marks the code as already added", async ({
      page,
    }) => {
      await openForm(page);
      await pickCondition(page, kind, first);

      await test.step("Before saving", async () => {
        const option = await searchCondition(page, kind, first);
        await expect(option).toHaveAccessibleDescription(/Already added/);
        await option.click();
        await expect(toast(page, copy.duplicateToast)).toBeVisible();
        await expect(conditionRow(page, first)).toHaveCount(1);
      });

      await test.step("After saving", async () => {
        await submitAndExpectSuccess(page);
        await openForm(page);
        await expect(conditionRow(page, first)).toBeVisible();
        const option = await searchCondition(page, kind, first);
        await expect(option).toHaveAccessibleDescription(/Already added/);
        await option.click();
        // The reload cleared the first warning, so this one is new.
        await expect(toast(page, copy.duplicateToast)).toBeVisible();
        await expect(conditionRow(page, first)).toHaveCount(1);
      });
    });

    test("saves a term that is not in the value set as typed", async ({
      page,
    }) => {
      const typed = uncodedTerm();
      const saved = (display: string) =>
        savedConditionCode(kind, ids.patientId, ids.encounterId, display);

      await test.step("A listed name is not offered as typed", async () => {
        await openForm(page);
        await searchCondition(page, kind, first);
        await expect(typedOption(page, first)).toHaveCount(0);
        await page.keyboard.press("Escape");
      });

      await test.step("Pick the typed term and save it", async () => {
        await addTypedCondition(page, kind, typed);
        await expect(conditionRow(page, typed)).toContainText("Assign code");
        await submitAndExpectSuccess(page);
        await expect
          .poll(() => saved(typed))
          .toEqual({ ...OTHER_CODE, display: typed });
      });

      await test.step("Flag the same typed term again, allow a different one", async () => {
        await openForm(page);
        await expect(conditionRow(page, typed)).toBeVisible();

        await addTypedCondition(page, kind, typed.toUpperCase());
        await expect(toast(page, copy.duplicateToast)).toBeVisible();
        await expect(conditionRow(page, typed)).toHaveCount(1);
        await expect(conditionRow(page, typed.toUpperCase())).toHaveCount(0);

        const anotherTyped = uncodedTerm();
        await addTypedCondition(page, kind, anotherTyped);
        await expect(conditionRow(page, anotherTyped)).toBeVisible();
      });
    });

    test("assigns a code to an unsaved typed term", async ({ page }) => {
      const typed = uncodedTerm();

      await test.step("The row stays active, marked Assigned, with focus in it", async () => {
        await openForm(page);
        await addTypedCondition(page, kind, typed);
        await conditionRow(page, typed)
          .getByRole("button", { name: "Assign code" })
          .click();
        await page.getByPlaceholder("Search", { exact: true }).fill(first);
        await valueSetColumn(page.locator("body"), "search")
          .getByRole("option", { name: first, exact: true })
          // While results load, it can also be listed under Recently Used.
          .first()
          .click();
        const row = conditionRow(page, first);
        await expect(row).toContainText("Assigned");
        await expect(
          row.getByRole("button", { name: "Assign code" }),
        ).toHaveCount(0);
        await expectRowActive(page, first, true);
        await expect(row.locator(":focus")).toHaveCount(1);
      });

      await test.step("Removed and added again, it is not marked Assigned", async () => {
        await rowActions(conditionRow(page, first)).click();
        await page.getByRole("menuitem", { name: copy.remove }).click();
        await expect(conditionRow(page, first)).toHaveCount(0);
        await pickCondition(page, kind, first);
        await expect(conditionRow(page, first)).toBeVisible();
        await expect(conditionRow(page, first)).not.toContainText("Assigned");
      });
    });

    test("swaps a typed term for a coded one", async ({ page }) => {
      const typed = uncodedTerm();
      const saved = (display: string) =>
        savedConditionCode(kind, ids.patientId, ids.encounterId, display);

      await test.step("Save a typed term", async () => {
        await openForm(page);
        await addTypedCondition(page, kind, typed);
        await submitAndExpectSuccess(page);
      });

      await test.step("Assign a code; the row shows Assigned until saved", async () => {
        await openForm(page);
        await conditionRow(page, typed)
          .getByRole("button", { name: "Assign code" })
          .click();
        const search = page.getByPlaceholder("Search", { exact: true });
        await expect(search).toHaveValue(typed);
        await search.fill(first);
        await valueSetColumn(page.locator("body"), "search")
          .getByRole("option", { name: first, exact: true })
          // While results load, it can also be listed under Recently Used.
          .first()
          .click();
        const codedRow = conditionRow(page, first);
        await expect(codedRow).toBeVisible();
        await expect(codedRow).not.toContainText("Assign code");
        await expect(codedRow).toContainText("Assigned");
        await submitAndExpectSuccess(page);

        await expect.poll(() => saved(first)).toMatchObject({ display: first });
        expect((await saved(first))?.code).not.toBe(OTHER_CODE.code);
        expect(await saved(typed)).toBeNull();
      });

      await test.step("Once saved, it is no longer marked Assigned", async () => {
        await openForm(page);
        await expect(conditionRow(page, first)).toBeVisible();
        await expect(conditionRow(page, first)).not.toContainText("Assigned");
      });
    });

    test("records, clears and changes a body site", async ({ page }) => {
      const [firstSite, secondSite] = BODY_SITES;
      const row = conditionRow(page, first);
      const bodySite = () =>
        savedBodySite(copy.api, ids.patientId, ids.encounterId, first);

      await test.step("Clear an unsaved site from the picker", async () => {
        await openForm(page);
        await pickCondition(page, kind, first);
        await setBodySite(page, row, firstSite);
        await row.getByRole("combobox").filter({ hasText: firstSite }).click();
        await page.getByRole("button", { name: "Clear", exact: true }).click();
        await expect(
          row.getByRole("combobox").filter({ hasText: /^Add Body Site$/ }),
        ).toBeVisible();
      });

      await test.step("Record a body site", async () => {
        await setBodySite(page, row, firstSite);
        await submitAndExpectSuccess(page);
        await expect.poll(bodySite).toBe(firstSite);
      });

      await test.step("Change the saved site, which can't be cleared", async () => {
        await openForm(page);
        await row.getByRole("combobox").filter({ hasText: firstSite }).click();
        // The backend keeps a saved site when sent none, so there's no Clear.
        await expect(
          page.getByRole("button", { name: "Clear", exact: true }),
        ).toHaveCount(0);
        await page.keyboard.press("Escape");
        await changeBodySite(page, row, firstSite, secondSite);
        await submitAndExpectSuccess(page);
        await expect.poll(bodySite).toBe(secondSite);
      });
    });

    test("edits the note on the active row and shows it on others", async ({
      page,
    }) => {
      const note = faker.lorem.sentence();

      await test.step("The new row's note is a field", async () => {
        await openForm(page);
        await pickCondition(page, kind, first);
        await noteField(page, first).fill(note);
      });

      await test.step("Off the row, the note reads as text", async () => {
        await addField(page, kind).click();
        await expect(noteField(page, first)).toBeHidden();
        await expect(notePreview(page, first)).toContainText(`Note: ${note}`);
        await submitAndExpectSuccess(page);
      });

      await test.step("The saved note opens as a field again", async () => {
        await openForm(page);
        await expect(notePreview(page, first)).toContainText(note);
        await notePreview(page, first).click();
        await expect(noteField(page, first)).toBeFocused();
        await expect(noteField(page, first)).toHaveValue(note);
      });
    });

    test("marks a saved row as entered in error and allows adding the code again", async ({
      page,
    }) => {
      const row = conditionRow(page, first);

      await test.step("Save a row", async () => {
        await openForm(page);
        await pickCondition(page, kind, first);
        await submitAndExpectSuccess(page);
        await openForm(page);
      });

      await test.step("Only a saved row offers Entered in Error", async () => {
        await rowField(row, "Verification").click();
        await expect(optionByLabel(page, "Entered in Error")).toContainText(
          OPTION_DESCRIPTIONS["Entered in Error"],
        );
        await page.keyboard.press("Escape");
      });

      await test.step("Mark it from the ⋯ menu; Verification takes it back", async () => {
        await rowActions(row).click();
        await expect(
          page.getByRole("menuitem", { name: copy.remove }),
        ).toHaveCount(0);
        await page
          .getByRole("menuitem", { name: "Mark as entered in error" })
          .click();
        await expect(rowField(row, "Verification")).toContainText(
          "Entered in Error",
        );
        await expect(rowActions(row)).toBeDisabled();

        await rowField(row, "Verification").click();
        await optionByLabel(page, "Confirmed").click();
        await expect(rowActions(row)).toBeEnabled();

        await rowActions(row).click();
        await page
          .getByRole("menuitem", { name: "Mark as entered in error" })
          .click();
        await submitAndExpectSuccess(page);
      });

      await test.step("After saving, the row can't be edited", async () => {
        await openForm(page);
        await expect(rowField(row, "Verification")).toContainText(
          "Entered in Error",
        );
        await expect(rowField(row, "Status")).toBeDisabled();
        await expect(rowActions(row)).toBeDisabled();
      });

      await test.step("The same code can be added again", async () => {
        const option = await searchCondition(page, kind, first);
        await expect(option).not.toHaveAccessibleDescription(/Already added/);
        await option.click();
        await expect(row).toHaveCount(2);
        await expect(toast(page, copy.duplicateToast)).toHaveCount(0);
        // The new one is active: its note shows as a field.
        await expect(noteField(page, first)).toBeVisible();
        await submitAndExpectSuccess(page);
      });
    });

    test("describes each status and verification option", async ({ page }) => {
      const row = conditionRow(page, first);
      await openForm(page);
      await pickCondition(page, kind, first);

      await test.step("Status options, grouped Ongoing and Ended", async () => {
        await rowField(row, "Status").click();
        const listbox = page.getByRole("listbox");
        await expect(
          listbox.getByText("Ongoing", { exact: true }),
        ).toBeVisible();
        await expect(listbox.getByText("Ended", { exact: true })).toBeVisible();
        for (const status of CLINICAL_STATUSES) {
          await expect(optionByLabel(page, status)).toContainText(
            OPTION_DESCRIPTIONS[status],
          );
        }
        await page.keyboard.press("Escape");
      });

      await test.step("Verification options, without Entered in Error for a new row", async () => {
        await rowField(row, "Verification").click();
        for (const verification of VERIFICATION_STATUSES) {
          await expect(optionByLabel(page, verification)).toContainText(
            OPTION_DESCRIPTIONS[verification],
          );
        }
        await expect(optionByLabel(page, "Entered in Error")).toHaveCount(0);
        await page.keyboard.press("Escape");
      });
    });

    test("adds from the mobile card and records a body site", async ({
      page,
    }) => {
      const [site] = BODY_SITES;
      await page.setViewportSize(MOBILE);
      await openForm(page);

      await test.step("Picking opens the new row's card", async () => {
        await pickCondition(page, kind, first);
        const card = page.getByRole("dialog", { name: first });
        await expect(card).toBeVisible();
        await expect(
          card.getByRole("button", { name: copy.back }),
        ).toBeVisible();
        await expect(card.getByText("1 of 1", { exact: true })).toBeVisible();
      });

      await test.step("Pick a body site in the card and close it", async () => {
        const card = page.getByRole("dialog", { name: first });
        await card.getByRole("button", { name: /^Body Site/ }).click();
        await page.getByPlaceholder("Select Body Site").fill(site);
        await valueSetColumn(page.locator("body"), "search")
          .getByRole("option", { name: site, exact: true })
          .click();
        await expect(card.getByText(site, { exact: true })).toBeVisible();
        await card.getByRole("button", { name: "Done", exact: true }).click();
        await expect(card).toBeHidden();
      });

      await test.step("The list marks it new until it is saved", async () => {
        const item = page
          .getByRole("listitem")
          .filter({ has: page.getByText(first, { exact: true }) });
        await expect(item.getByText("New", { exact: true })).toBeVisible();
        await expect(
          page.getByText(copy.listHint, { exact: true }),
        ).toBeVisible();
        await submitAndExpectSuccess(page);
        await expect
          .poll(() =>
            savedBodySite(copy.api, ids.patientId, ids.encounterId, first),
          )
          .toBe(site);
      });

      await test.step("The saved row shows its site after reload", async () => {
        await openForm(page);
        const item = page
          .getByRole("listitem")
          .filter({ has: page.getByText(first, { exact: true }) });
        await expect(item.getByText(site, { exact: true })).toBeVisible();
        await expect(item.getByText("New", { exact: true })).toHaveCount(0);
      });
    });
  });
}
