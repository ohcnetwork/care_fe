import { format, parseISO } from "date-fns";
import { createTestEncounter } from "tests/helper/encounter";
import { createTestPatient } from "tests/helper/patient";
import { questionBlock } from "tests/helper/questionnaireV2";
import { type Locator, type Page, expect } from "tests/test";

/**
 * Fill-flow interaction helpers, targeting the v2 fill page (the one-scroll
 * form renderer). Everything scopes through `questionBlock` — the
 * `data-question-id` leaf block for an exact label — because the page also
 * renders every question title in the outline sidebar, so bare
 * `getByText(label)` matches twice.
 */

/**
 * Gives a fill test its own patient and response history. Sharing an
 * encounter lets concurrent tests change the values shown on Updates;
 * sharing a patient eventually hits the backend's active-encounter limit.
 */
export async function createQuestionnaireEncounter(
  facilityId: string,
  {
    status = "in_progress",
    encounterClass = "amb",
    start = new Date(),
    organizations = [],
  }: {
    status?: "in_progress" | "planned";
    encounterClass?: "amb" | "imp";
    start?: Date;
    organizations?: string[];
  } = {},
): Promise<{ patientId: string; encounterId: string }> {
  const patientId = await createTestPatient("Questionnaire Test");
  const encounterId = await createTestEncounter(facilityId, patientId, {
    status,
    encounterClass,
    period: { start: start.toISOString() },
    organizations,
  });
  return { patientId, encounterId };
}

/**
 * Fills a string (single-line) input field identified by its label.
 */
export async function fillStringField(
  page: Page,
  labelText: string,
  value: string,
) {
  const block = questionBlock(page, labelText);
  await block.scrollIntoViewIfNeeded();
  await block.getByRole("textbox").fill(value);
}

/**
 * Clears a string input field identified by its label.
 */
export async function clearStringField(page: Page, labelText: string) {
  const block = questionBlock(page, labelText);
  await block.scrollIntoViewIfNeeded();
  await block.getByRole("textbox").clear();
}

/**
 * Picks today in the block's first empty date picker (a repeating question
 * can have several), then closes the calendar. Returns the picked day as a
 * response card shows it (`dd/MM/yyyy`). The day is read from the calendar
 * and clicked by that day, so a run that crosses midnight still picks and
 * reports one consistent day.
 */
export async function pickToday(block: Locator, page: Page): Promise<string> {
  return (await pickCalendarDay(block, page, "today")).shown;
}

/**
 * Like `pickToday`, but `"other"` picks a different day of the same month
 * (the 1st, or the 2nd when today is the 1st), so two answers can differ.
 * `open: "keyboard"` opens the picker with Enter instead of a click, for a
 * picker another control covers. Returns the day as submitted
 * (`yyyy-MM-dd`) and as a response card shows it (`dd/MM/yyyy`).
 */
export async function pickCalendarDay(
  block: Locator,
  page: Page,
  day: "today" | "other",
  open: "click" | "keyboard" = "click",
): Promise<{ iso: string; shown: string }> {
  const emptyPickers = block.getByRole("button", {
    name: "Pick a date",
    exact: true,
  });
  await expect(emptyPickers.first()).toBeVisible();
  const before = await emptyPickers.count();
  if (open === "keyboard") {
    await emptyPickers.first().press("Enter");
  } else {
    await emptyPickers.first().click();
  }
  const today = await page
    .locator('[role="gridcell"][data-today]')
    .getAttribute("data-day");
  if (!today) throw new Error("The calendar marks no day as today");
  const month = today.slice(0, 8);
  const iso =
    day === "today" ? today : `${month}${today.endsWith("-01") ? "02" : "01"}`;
  // A date question's picker (calendar in a tab panel) stays open after a
  // pick; a date-time question's closes itself, and an Escape it no longer
  // catches would reach the fill page, whose Esc shortcut minimizes it.
  const staysOpen =
    (await page
      .getByRole("grid")
      .locator("xpath=ancestor::*[@role='tabpanel']")
      .count()) > 0;
  await page.locator(`[role="gridcell"][data-day="${iso}"] button`).click();
  if (staysOpen) await page.keyboard.press("Escape");
  await expect(page.getByRole("grid")).toHaveCount(0);
  await expect(emptyPickers).toHaveCount(before - 1);
  return { iso, shown: format(parseISO(iso), "dd/MM/yyyy") };
}

/**
 * Asserts whether a question is on the canvas. Hidden (enable_when-false)
 * questions unmount entirely, so the assertion is on block count — a
 * visible label would also exist as an outline row, which this ignores.
 */
export async function checkVisibility(
  page: Page,
  labelText: string,
  shouldBeVisible: boolean,
) {
  const block = questionBlock(page, labelText);
  if (shouldBeVisible) {
    await expect(block).toBeVisible();
  } else {
    await expect(block).toHaveCount(0);
  }
}

/**
 * Clicks the submit button on the fill page ("Save Changes" per the
 * reference design).
 */
export async function submitForm(page: Page) {
  await page.getByRole("button", { name: "Save Changes", exact: true }).click();
}

/**
 * Asserts that a questionnaire field shows a validation error (the error
 * paragraphs render inside the question's block).
 */
export async function expectFieldError(page: Page, labelText: string) {
  await expect(
    questionBlock(page, labelText).locator("p.text-red-600"),
  ).toBeVisible();
}

/**
 * Submits the form and waits for the success toast of this submit.
 *
 * A spec that submits twice (create, then edit) can still have the first
 * success toast on screen, so a plain text match finds two toasts and fails
 * strict mode, or passes on the stale one. Toasts already shown are marked
 * before the click, and only an unmarked toast counts.
 */
export async function submitAndExpectSuccess(page: Page) {
  const toasts = page.locator(".toaster.group [data-sonner-toast]");
  await toasts.evaluateAll((elements) =>
    elements.forEach((element) =>
      element.setAttribute("data-e2e-earlier-toast", ""),
    ),
  );
  await submitForm(page);
  await expect(
    page
      .locator(
        ".toaster.group [data-sonner-toast]:not([data-e2e-earlier-toast])",
      )
      .filter({ hasText: /questionnaire submitted successfully/i }),
  ).toBeVisible();
}

/**
 * After submission, waits for navigation to the encounter updates page and
 * for the submitted response's answers to render, then asserts that
 * `expectedValues` are visible on the page and `excludedValues` are NOT
 * visible in the Questionnaire Responses list.
 */
export async function verifySubmittedValues(
  page: Page,
  expectedValues: string[],
  excludedValues: string[] = [],
) {
  await page.waitForURL(/\/encounter\/[^/]+\/updates/);
  const responses = page.getByRole("region", {
    name: "Questionnaire Responses",
  });
  // The responses widget shows a skeleton until its list query settles, and
  // every row of a response renders together. Waiting for an answer row
  // keeps the `excludedValues` checks from passing on a still-loading page.
  await expect(responses.locator("tr, dl > div").first()).toBeVisible();

  for (const val of expectedValues) {
    const locator = page.getByText(val, { exact: true }).first();
    await locator.scrollIntoViewIfNeeded();
    await expect(locator).toBeVisible();
  }

  // Only the submitted responses: a short value such as "1" can also be any
  // count on the page (the encounter history badge shows the patient's
  // encounter count), which made these checks fail at random.
  for (const val of excludedValues) {
    await expect(responses.getByText(val, { exact: true })).toBeHidden();
  }
}

/**
 * Verifies that specific question labels have expected values on the overview page.
 * Scopes value assertion to the same row as the label, avoiding false positives
 * from generic values like "Yes"/"No" appearing elsewhere on the page. Answers
 * render as table rows, or as term/definition pairs in workspace panels.
 */
export async function verifyLabelledValues(
  page: Page,
  pairs: [label: string, value: string][],
) {
  await page.waitForURL(/\/encounter\/[^/]+\/updates/);

  // Each row lookup and `toHaveText` auto-wait for the responses to load.
  for (const [label, value] of pairs) {
    const row = page
      .locator("tr, dl > div")
      .filter({ has: page.getByText(label, { exact: true }) })
      .first();
    await row.scrollIntoViewIfNeeded();
    await expect(row.locator("td, dd").last()).toHaveText(value);
  }
}

/**
 * Selects a boolean (Yes/No) option for a question identified by its label.
 * The v2 boolean input is a radiogroup of chips named "Yes"/"No".
 */
export async function selectBooleanOption(
  page: Page,
  labelText: string,
  option: "Yes" | "No",
) {
  const block = questionBlock(page, labelText);
  await block.scrollIntoViewIfNeeded();
  await block.getByRole("radio", { name: option, exact: true }).click();
}

/**
 * Clears a boolean selection by clicking the currently selected option again.
 * Only works when the question is not required (legacy RadioInput contract,
 * preserved by the v2 BooleanInput).
 */
export async function clearBooleanField(
  page: Page,
  labelText: string,
  currentOption: "Yes" | "No",
) {
  await selectBooleanOption(page, labelText, currentOption);
}
