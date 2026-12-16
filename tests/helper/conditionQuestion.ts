import { type Locator, type Page, expect } from "@playwright/test";
import { questionBlock } from "tests/helper/questionnaireV2";
import { valueSetColumn } from "tests/helper/ui";

/**
 * Helpers for the Diagnosis and Symptom questions, which share one layout:
 * on desktop a table of rows above an add field that is also the search;
 * on mobile a list whose rows open as cards.
 */

export type ConditionKind = "diagnosis" | "symptom";

/** What each question calls things, as the UI shows them. */
export const CONDITION_QUESTION = {
  diagnosis: {
    slug: "diagnosis",
    valueSet: "system-condition-code",
    title: "Diagnosis",
    api: "diagnosis",
    addPlaceholder: /^Add (another )?Diagnosis$/,
    listHint: "Tap a diagnosis to edit it.",
    back: "All diagnoses",
    remove: "Remove Diagnosis",
    duplicateToast: "Diagnosis already exists!",
    historyButton: "Diagnosis History",
    historyDialog: "Past Diagnoses",
  },
  symptom: {
    slug: "symptom",
    valueSet: "system-symptom-code",
    title: "Symptom",
    api: "symptom",
    addPlaceholder: /^Add (another )?Symptom$/,
    listHint: "Tap a symptom to edit it.",
    back: "All symptoms",
    remove: "Remove Symptom",
    duplicateToast: "Symptom already exists!",
    historyButton: "Symptom History",
    historyDialog: "Past Symptoms",
  },
} as const;

export const CLINICAL_STATUSES = [
  "Active",
  "Recurrence",
  "Relapse",
  "Inactive",
  "Remission",
  "Resolved",
] as const;

export const VERIFICATION_STATUSES = [
  "Unconfirmed",
  "Provisional",
  "Differential",
  "Confirmed",
  "Refuted",
] as const;

export const SEVERITIES = ["Mild", "Moderate", "Severe"] as const;

/** The one-line description under each Status and Verification option. */
export const OPTION_DESCRIPTIONS = {
  Active: "Present and currently being managed",
  Recurrence: "Came back after it had resolved",
  Relapse: "Came back after a period of remission",
  Inactive: "Not present now, but may come back",
  Remission: "Signs and symptoms gone, may return",
  Resolved: "Fully resolved, not expected to return",
  Unconfirmed: "Not enough evidence yet",
  Provisional: "Tentative, still being assessed",
  Differential: "One of several being considered",
  Confirmed: "Enough evidence to be sure",
  Refuted: "Ruled out by evidence",
  "Entered in Error": "Recorded by mistake",
} as const;

const escapeRegExp = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The question's title, in its card: a spot outside the table to click. */
export function questionTitle(page: Page, kind: ConditionKind) {
  const { title } = CONDITION_QUESTION[kind];
  return questionBlock(page, title)
    .locator("label")
    .filter({ hasText: new RegExp(`^${title}$`) });
}

/** The add field: on desktop it is the search input itself. */
export function addField(page: Page, kind: ConditionKind) {
  return page.getByPlaceholder(CONDITION_QUESTION[kind].addPlaceholder);
}

/** The table row of `name` (the row holding its fields, not its note).
 *  Matched on the exact name, so "Fever" doesn't also find "Fever with
 *  chills". */
export function conditionRow(page: Page, name: string) {
  return page
    .getByRole("row")
    .filter({ has: page.getByText(name, { exact: true }) });
}

/** Waits two frames: the form decides whether to open its add picker on the
 *  frame after the saved rows load, so a check that it stayed closed waits
 *  for that decision. */
export async function afterNextFrames(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
}

/**
 * The group of a row and its note line. Its `data-active` marks the active
 * row, which the table outlines; CSS is the only way to read that state.
 */
function rowGroup(page: Page, name: string) {
  return page
    .locator("tbody[data-row-key]")
    .filter({ has: page.getByText(name, { exact: true }) });
}

/**
 * Whether `name`'s row is the active one: outlined, with its note as a
 * field. (A row with a saved note shows it as text when not active.)
 */
export async function expectRowActive(
  page: Page,
  name: string,
  active: boolean,
) {
  const group = rowGroup(page, name);
  const note = noteField(page, name);
  if (active) {
    await expect(group).toHaveAttribute("data-active", "true");
    await expect(note).toBeVisible();
  } else {
    await expect(group).not.toHaveAttribute("data-active");
    await expect(note).toBeHidden();
  }
}

/** The active row's note field. */
export function noteField(page: Page, name: string) {
  return page.getByRole("textbox", { name: `Note for ${name}`, exact: true });
}

/** A row's note shown as text ("Note: …"), which opens the field. */
export function notePreview(page: Page, name: string) {
  return page.getByRole("button", {
    name: new RegExp(`Note for ${escapeRegExp(name)}$`),
  });
}

/** The row's Status, Severity or Verification picker, named "<field> <value>". */
export function rowField(
  row: Locator,
  field: "Status" | "Severity" | "Verification",
) {
  return row.getByRole("combobox", { name: new RegExp(`^${field}\\b`) });
}

/** A row's ⋯ menu button. */
export function rowActions(row: Locator) {
  return row.getByRole("button", { name: "Actions", exact: true });
}

/**
 * A select option by its exact label. Status and verification options also
 * carry a description line, which is part of their accessible name, so the
 * label text is matched exactly instead ("Active" mustn't find "Inactive").
 */
export function optionByLabel(page: Page, label: string) {
  return page
    .getByRole("option")
    .filter({ has: page.getByText(label, { exact: true }) });
}

/** The add field's search, opened: on mobile a button opens the picker's
 *  drawer, whose search takes focus. */
export async function openAddSearch(page: Page, kind: ConditionKind) {
  const search = addField(page, kind);
  if (!(await search.isVisible())) {
    await page
      .getByRole("combobox")
      .filter({ hasText: CONDITION_QUESTION[kind].addPlaceholder })
      .click();
  }
  return search;
}

/** Types `name` into the add field and returns its option in the results. */
export async function searchCondition(
  page: Page,
  kind: ConditionKind,
  name: string,
) {
  const search = await openAddSearch(page, kind);
  await search.fill(name);
  const option = valueSetColumn(page.locator("body"), "search").getByRole(
    "option",
    { name, exact: true },
  );
  await expect(option).toBeVisible();
  return option;
}

/** Adds `name` by clicking its option. */
export async function pickCondition(
  page: Page,
  kind: ConditionKind,
  name: string,
) {
  await (await searchCondition(page, kind, name)).click();
}

/**
 * Adds `name` from the keyboard: ↓ until its option is highlighted, then
 * Enter, as a clinician typing in the add field would.
 */
export async function pickConditionWithKeyboard(
  page: Page,
  kind: ConditionKind,
  name: string,
) {
  const option = await searchCondition(page, kind, name);
  const options = page.getByRole("listbox").getByRole("option");
  const total = await options.count();
  for (let step = 0; step <= total; step++) {
    if ((await option.getAttribute("aria-selected")) === "true") break;
    await page.keyboard.press("ArrowDown");
  }
  await expect(option).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
}

/**
 * Opens the question's form and waits for the encounter's saved rows to
 * load, so every test edits a fully loaded form.
 */
export async function openConditionForm(
  page: Page,
  kind: ConditionKind,
  url: string,
  { patientId, encounterId }: { patientId: string; encounterId: string },
) {
  const saved = page.waitForResponse((response) => {
    const responseUrl = new URL(response.url());
    return (
      responseUrl.pathname ===
        `/api/v1/patient/${patientId}/${CONDITION_QUESTION[kind].api}/` &&
      responseUrl.searchParams.get("encounter") === encounterId
    );
  });
  await page.goto(url);
  await saved;
}
