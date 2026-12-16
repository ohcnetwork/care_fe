import { faker } from "@faker-js/faker";
import {
  expect,
  type Locator,
  type Page,
  type Request,
} from "@playwright/test";

import { adminApiHeaders, apiBaseUrl } from "./questionnaireV2";
import { expectAndDismissToast } from "./ui";

/** A question as the questionnaire API stores it. */
export interface StudioQuestion {
  id: string;
  link_id: string;
  text: string;
  type: string;
  description?: string;
  required?: boolean;
  repeats?: boolean;
  answer_option?: { value: string }[];
  enable_when?: { question: string; operator: string; answer: unknown }[];
  /** `containerClasses` holds a group's sub-question layout preset. */
  styling_metadata?: { classes?: string; containerClasses?: string };
  questions?: StudioQuestion[];
}

/** An action as the questionnaire API stores it: a condition over the
 *  answers (`q_<link_id>`) and the steps it runs when that holds. */
export interface StudioAction {
  condition: string;
  instructions: {
    slug: string;
    params: Record<string, unknown>;
    context: string;
  }[];
}

/** The questionnaire fields the studio specs read back from the API. */
export interface StudioQuestionnaire {
  id: string;
  title: string;
  slug: string;
  description: string;
  status: string;
  subject_type: string;
  /** The version: only a change to the questions moves it. */
  internal_revision: number;
  questions: StudioQuestion[];
  actions: StudioAction[];
}

/** A question of `type` (string by default) with a fresh id and link_id;
 *  `extra` adds or overrides fields. */
export function studioQuestion(
  text: string,
  type = "string",
  extra: Partial<StudioQuestion> = {},
): StudioQuestion {
  return {
    id: crypto.randomUUID(),
    link_id: faker.string.alphanumeric(8),
    text,
    type,
    ...extra,
  };
}

/** An action step that shows `message` to whoever submitted the form. */
export function showMessageStep(
  message: string,
): StudioAction["instructions"][number] {
  return { slug: "show_message", params: { message }, context: "self" };
}

/**
 * Creates an instance encounter questionnaire through the API, for the
 * studio to open. Pass a unique title and slug.
 */
export async function createStudioQuestionnaire({
  title,
  slug,
  status = "draft",
  questions = [],
  actions = [],
}: {
  title: string;
  slug: string;
  status?: "active" | "draft";
  questions?: StudioQuestion[];
  actions?: StudioAction[];
}): Promise<StudioQuestionnaire> {
  const response = await fetch(`${apiBaseUrl()}/api/v1/questionnaire/`, {
    method: "POST",
    headers: adminApiHeaders(),
    body: JSON.stringify({
      title,
      slug,
      description: "",
      version: "1.0",
      status,
      subject_type: "encounter",
      auth_context: "instance",
      organizations: [],
      questions,
      actions,
    }),
  });
  if (!response.ok) {
    throw new Error(
      `Failed to create questionnaire: ${response.status} — ${await response.text()}`,
    );
  }
  return (await response.json()) as StudioQuestionnaire;
}

/** Reads a questionnaire through the API. */
export async function fetchStudioQuestionnaire(
  id: string,
): Promise<StudioQuestionnaire> {
  const response = await fetch(`${apiBaseUrl()}/api/v1/questionnaire/${id}/`, {
    headers: adminApiHeaders(),
  });
  if (!response.ok) {
    throw new Error(
      `Failed to read questionnaire ${id}: ${response.status} — ${await response.text()}`,
    );
  }
  return (await response.json()) as StudioQuestionnaire;
}

/**
 * Opens the studio (`{basePath}/{id}/edit`) and waits until it can be
 * edited. With questions, the first one is selected; without, the
 * inspector shows Form Settings.
 */
export async function openQuestionnaireStudio(
  page: Page,
  id: string,
  basePath = "/admin/questionnaires",
): Promise<void> {
  await page.goto(`${basePath}/${id}/edit`);
  await expect(
    page.getByRole("button", { name: /^Save Changes/ }),
  ).toBeVisible();
}

/** The selected question's Answer type picker in the studio inspector. */
export function studioTypePicker(page: Page): Locator {
  return page.getByRole("combobox", { name: "Question Type", exact: true });
}

/**
 * Picks the selected question's answer type by its rows in the type picker:
 * the type, then Group's or Structured's sub-type. With `label`, waits for
 * the picker to show it; a blocked change keeps the old type, so specs
 * checking one leave `label` out.
 */
export async function pickAnswerType(
  page: Page,
  pick: [type: string] | [type: string, subType: string],
  label?: string,
): Promise<void> {
  await studioTypePicker(page).click();
  for (const value of pick) {
    await page
      .locator(`[data-slot="command-item"][data-value="${value}"]`)
      .click();
  }
  if (label) await expect(studioTypePicker(page)).toContainText(label);
}

/** The badges beside the studio header's title: the saved version and status. */
export function studioHeaderBadges(page: Page, title: string): Locator {
  return page
    .getByRole("heading", { level: 1, name: title, exact: true })
    .locator("..")
    .locator('[data-slot="badge"]');
}

/**
 * The studio outline's question tree. Its rows are buttons named by the
 * question title; top-level rows are its direct children, sub-questions
 * sit one level deeper.
 */
export function studioOutline(page: Page): Locator {
  return page.getByRole("navigation", { name: "Structure" });
}

/** The studio outline rows of the top-level questions, in order. */
export function studioTopLevelRows(page: Page): Locator {
  return studioOutline(page).locator(":scope > button");
}

/** Saves the studio and closes its toast, so a later save's can be told apart. */
export async function saveStudioChanges(page: Page): Promise<void> {
  await page.getByRole("button", { name: /^Save Changes/ }).click();
  await expectAndDismissToast(page, "Questionnaire updated successfully");
}

/** Opens `question` in the studio of questionnaire `id`. */
export async function editInStudio(
  page: Page,
  id: string,
  question: StudioQuestion,
): Promise<void> {
  await openQuestionnaireStudio(page, id);
  await studioOutline(page)
    .getByRole("button", { name: question.text, exact: true })
    .click();
  await expect(
    page.getByRole("textbox", { name: "Question Title" }),
  ).toHaveValue(question.text);
}

export type StudioBehaviour = "Required" | "Repeatable" | "Read only";

/** Sets one of the selected question's behaviour checkboxes. */
export async function setBehaviour(
  page: Page,
  name: StudioBehaviour,
  checked: boolean,
): Promise<void> {
  const toggle = page.getByRole("checkbox", { name, exact: true });
  await toggle.setChecked(checked);
  await expect(toggle).toHaveAttribute("aria-checked", String(checked));
}

/** Ticks `name` on each of `questions` in the studio, then saves once. */
export async function setBehaviourOnEach(
  page: Page,
  id: string,
  questions: StudioQuestion[],
  name: StudioBehaviour,
): Promise<void> {
  await setBehaviours(
    page,
    id,
    questions.map((question) => [question, { [name]: true }]),
  );
}

/** Sets behaviour checkboxes on each question in the studio, then saves once. */
export async function setBehaviours(
  page: Page,
  id: string,
  settings: [
    question: StudioQuestion,
    behaviours: Partial<Record<StudioBehaviour, boolean>>,
  ][],
): Promise<void> {
  await openQuestionnaireStudio(page, id);
  for (const [question, behaviours] of settings) {
    await studioOutline(page)
      .getByRole("button", { name: question.text, exact: true })
      .click();
    await expect(
      page.getByRole("textbox", { name: "Question Title" }),
    ).toHaveValue(question.text);
    for (const [name, checked] of Object.entries(behaviours)) {
      await setBehaviour(page, name as StudioBehaviour, checked);
    }
  }
  await saveStudioChanges(page);
}

/** Records the full-body saves (PUT) the studio sends for questionnaire `id`. */
export function trackQuestionnaireUpdates(page: Page, id: string): Request[] {
  const updates: Request[] = [];
  page.on("request", (request) => {
    if (
      request.method() === "PUT" &&
      new URL(request.url()).pathname === `/api/v1/questionnaire/${id}/`
    )
      updates.push(request);
  });
  return updates;
}

/** Opens the studio's Actions panel from the outline. */
export async function openStudioActions(page: Page): Promise<void> {
  await page.getByRole("button", { name: /^Actions\b/ }).click();
  await expect(
    page.getByRole("heading", { level: 2, name: "Actions", exact: true }),
  ).toBeVisible();
}

/** The Actions panel card of action `n` (1-based), header and body. */
export function studioActionCard(page: Page, n: number): Locator {
  return page.locator('[data-slot="collapsible"]').filter({
    has: page.getByRole("button", { name: `Action ${n}`, exact: true }),
  });
}

/** Picks what an action step does, in the step's Instruction picker. */
export async function pickActionInstruction(
  instruction: Locator,
  name: string,
): Promise<void> {
  const page = instruction.page();
  await instruction.click();
  // While it opens, a second copy of the list can briefly render; the one
  // whose search box has focus is the picker the user is in.
  const picker = page
    .getByRole("dialog")
    .filter({ has: page.locator("input:focus") });
  await expect(picker).toHaveCount(1);
  // Each option is the instruction's name followed by its type badge.
  await picker
    .getByRole("option")
    .filter({ has: page.getByText(name, { exact: true }) })
    .click();
  await expect(instruction).toHaveText(name);
}
