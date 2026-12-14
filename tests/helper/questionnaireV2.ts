import { faker } from "@faker-js/faker";
import {
  expect,
  type Locator,
  type Page,
  type Request,
} from "@playwright/test";
import * as fs from "fs";
import * as path from "path";

import { filterSelectButton, waitForApiList, withSearch } from "./searchParams";
import { expectAndDismissToast, expectToast } from "./ui";

/** Deterministic fixtures seeded by the setup project
 *  (tests/support/questionnaireE2EFixtures.ts). */
export const KITCHEN_SINK_FACILITY_SLUG = "e2e-kitchen-sink-facility";
export const KITCHEN_SINK_INSTANCE_SLUG = "e2e-kitchen-sink-instance";
export const VERSIONED_SLUG = "e2e-versioned";
/** 18 records named `E2E Pagination 001..018`, facility-scoped, active. */
export const PAGINATION_TITLE_PREFIX = "E2E Pagination";
export const PAGINATION_FIXTURE_COUNT = 18;
/** 32 records named `E2E Admin List 001..032`, instance-scoped drafts (so no
 *  form picker lists them): 001..020 encounter, 021..032 patient. */
export const ADMIN_LIST_TITLE_PREFIX = "E2E Admin List";
export const ADMIN_LIST_FIXTURE_COUNT = 32;
export const ADMIN_LIST_ENCOUNTER_COUNT = 20;

/** `${prefix} 001` … `${prefix} ${count}`, the titles of a numbered fixture set. */
export function numberedFixtureTitles(
  prefix: string,
  count: number,
  start = 1,
): string[] {
  return Array.from(
    { length: count - start + 1 },
    (_, index) => `${prefix} ${String(start + index).padStart(3, "0")}`,
  );
}

/** Reads the admin bearer token captured by tests/setup/auth.setup.ts. */
export function adminApiHeaders(): Record<string, string> {
  const authFile = path.resolve("tests/.auth/user.json");
  const storageState = JSON.parse(fs.readFileSync(authFile, "utf-8"));
  const localStorage: { name: string; value: string }[] =
    storageState.origins?.[0]?.localStorage ?? [];
  const token = localStorage.find(
    (item) => item.name === "care_access_token",
  )?.value;
  if (!token) {
    throw new Error("No access token in tests/.auth/user.json — run setup");
  }
  return {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
}

export function apiBaseUrl(): string {
  return process.env.REACT_CARE_API_URL || "http://localhost:9000";
}

const slugCache = new Map<string, string>();

/**
 * Resolves a fixture questionnaire's id from its slug. The detail endpoint
 * looks up by external_id only (slug lookup is not supported) and the list
 * has no slug filter, so this lists broadly and matches client-side.
 */
export async function getQuestionnaireIdBySlug(slug: string): Promise<string> {
  const cached = slugCache.get(slug);
  if (cached) return cached;

  const limit = 100;
  let offset = 0;

  while (true) {
    const res = await fetch(
      `${apiBaseUrl()}/api/v1/questionnaire/?limit=${limit}&offset=${offset}`,
      {
        headers: adminApiHeaders(),
      },
    );
    if (!res.ok) {
      throw new Error(`Failed to list questionnaires: ${res.status}`);
    }
    const data = (await res.json()) as {
      results: { id: string; slug: string }[];
    };

    // Cache and check all results on this page
    for (const entry of data.results) {
      slugCache.set(entry.slug, entry.id);
      if (entry.slug === slug) {
        return entry.id;
      }
    }

    // If we got fewer results than the limit, we've reached the end
    if (data.results.length < limit) {
      break;
    }

    offset += limit;
  }

  throw new Error(
    `Fixture questionnaire "${slug}" not found — run the Playwright setup project`,
  );
}

/** Matches the questionnaire v2 detail URL on both mounts
 *  (`/facility/{id}/settings/questionnaires/{uuid}` and
 *  `/admin/questionnaires/{uuid}`). */
export const QUESTIONNAIRE_DETAIL_URL = /\/questionnaires\/[0-9a-f-]+$/;

/** The questionnaire id at the end of a detail page URL. */
export function questionnaireIdFromUrl(url: string): string {
  return new URL(url).pathname.split("/").at(-1) ?? "";
}

/** A question as the questionnaire API stores it. */
export interface QuestionDefinition {
  id: string;
  link_id: string;
  text: string;
  type: string;
  required?: boolean;
  repeats?: boolean;
  answer_option?: { value: string }[];
  enable_when?: { question: string; operator: string; answer: unknown }[];
  enable_behavior?: "all" | "any";
  questions?: QuestionDefinition[];
}

/** A string question with a fresh id and link_id. */
export function stringQuestion(text: string): QuestionDefinition {
  return {
    id: crypto.randomUUID(),
    link_id: faker.string.alphanumeric(8),
    text,
    type: "string",
  };
}

/** The questionnaire fields the specs read back from the API. */
export interface QuestionnaireRecord {
  id: string;
  title: string;
  slug: string;
  description: string;
  status: string;
  subject_type: string;
  internal_revision: number;
  questions: QuestionDefinition[];
}

/**
 * Creates an instance questionnaire through the API, for specs about what
 * happens to a questionnaire once it exists. Pass a unique title and slug.
 */
export async function createQuestionnaireViaApi({
  title,
  slug,
  description = "",
  status = "draft",
  subjectType = "encounter",
  questions = [],
}: {
  title: string;
  slug: string;
  description?: string;
  status?: "active" | "draft" | "retired";
  subjectType?: "encounter" | "patient";
  questions?: QuestionDefinition[];
}): Promise<QuestionnaireRecord> {
  const response = await fetch(`${apiBaseUrl()}/api/v1/questionnaire/`, {
    method: "POST",
    headers: adminApiHeaders(),
    body: JSON.stringify({
      title,
      slug,
      description,
      version: "1.0",
      status,
      subject_type: subjectType,
      auth_context: "instance",
      organizations: [],
      actions: [],
      questions,
    }),
  });
  if (!response.ok) {
    throw new Error(
      `Failed to create questionnaire: ${response.status} — ${await response.text()}`,
    );
  }
  return (await response.json()) as QuestionnaireRecord;
}

/**
 * Creates a questionnaire of the facility (`auth_context: facility`) through
 * the API, as the admin. The backend shares a new facility questionnaire
 * with the facility's root organization only (no department). Pass a unique
 * title and slug: response templates find their questionnaire by slug alone,
 * so a slug used twice anywhere breaks them.
 */
export async function createFacilityQuestionnaireViaApi({
  facilityId,
  title,
  slug,
  status = "active",
  subjectType = "encounter",
  questions = [],
}: {
  facilityId: string;
  title: string;
  slug: string;
  status?: "active" | "draft" | "retired";
  subjectType?: "encounter" | "location" | "device" | "facility";
  questions?: (QuestionDefinition | Record<string, unknown>)[];
}): Promise<QuestionnaireRecord> {
  const response = await fetch(`${apiBaseUrl()}/api/v1/questionnaire/`, {
    method: "POST",
    headers: adminApiHeaders(),
    body: JSON.stringify({
      title,
      slug,
      description: "",
      version: "1.0",
      status,
      subject_type: subjectType,
      auth_context: "facility",
      facility: facilityId,
      organizations: [],
      actions: [],
      questions,
    }),
  });
  if (!response.ok) {
    throw new Error(
      `Failed to create facility questionnaire: ${response.status} — ${await response.text()}`,
    );
  }
  return (await response.json()) as QuestionnaireRecord;
}

/** Reads a questionnaire through the API. */
export async function fetchQuestionnaireViaApi(
  id: string,
): Promise<QuestionnaireRecord> {
  const response = await fetch(`${apiBaseUrl()}/api/v1/questionnaire/${id}/`, {
    headers: adminApiHeaders(),
  });
  if (!response.ok) {
    throw new Error(
      `Failed to read questionnaire ${id}: ${response.status} — ${await response.text()}`,
    );
  }
  return (await response.json()) as QuestionnaireRecord;
}

/**
 * How many questionnaires the list returns for `filters`, e.g. `{ title }`
 * (contains, without case) or `{ slug }` (equals, without case).
 */
export async function countQuestionnairesViaApi(
  filters: Record<string, string>,
): Promise<number> {
  const response = await fetch(
    `${apiBaseUrl()}/api/v1/questionnaire/?${new URLSearchParams(filters)}`,
    { headers: adminApiHeaders() },
  );
  if (!response.ok) {
    throw new Error(
      `Failed to list questionnaires: ${response.status} — ${await response.text()}`,
    );
  }
  return ((await response.json()) as { count: number }).count;
}

/**
 * The badges next to the detail page's title: scope, status and version.
 * They show the saved record, not the form's unsaved values.
 */
export function questionnaireHeaderBadges(page: Page, title: string): Locator {
  return page
    .getByRole("heading", { level: 1, name: title, exact: true })
    .locator("..")
    .locator('[data-slot="badge"]');
}

/** Picks a status on the detail page and saves it. */
export async function saveQuestionnaireStatus(
  page: Page,
  status: "Active" | "Draft" | "Retired",
): Promise<void> {
  await questionnaireStatusRadio(page, status).click();
  await page.getByRole("button", { name: "Save Questionnaire" }).click();
  await expectAndDismissToast(page, "Questionnaire updated successfully");
}

/** Subject type radio labels of the create form. */
export type QuestionnaireSubjectTypeLabel =
  "Patient" | "Encounter" | "Referral" | "Location" | "Device" | "Facility";

export interface CreateQuestionnaireOptions {
  /** Mount base path, e.g. `/facility/${facilityId}/settings/questionnaires`
   *  or `/admin/questionnaires`. */
  basePath: string;
  /** Generate unique titles per PLAYWRIGHT_GUIDE (faker/Date.now). */
  title: string;
  /** Status radio to pick before saving (display label); default Draft. */
  status?: "Active" | "Draft" | "Retired";
  /** Subject type radio to pick (display label); default is the mount's
   *  first option — Patient on admin, Encounter on facility settings.
   *  Patient is admin-only (`SUBJECT_TYPES_FOR_CONTEXT`): facility settings
   *  has no Patient radio, so picking it there times out on the click. */
  subjectType?: QuestionnaireSubjectTypeLabel;
}

/** Whether `request` creates a questionnaire (`POST /api/v1/questionnaire/`). */
export function isQuestionnaireCreateRequest(request: Request): boolean {
  return (
    request.method() === "POST" &&
    /\/api\/v1\/questionnaire\/$/.test(new URL(request.url()).pathname)
  );
}

/** Records every questionnaire create request the page sends. */
export function trackQuestionnaireCreateRequests(page: Page): Request[] {
  const requests: Request[] = [];
  page.on("request", (request) => {
    if (isQuestionnaireCreateRequest(request)) requests.push(request);
  });
  return requests;
}

/** A Status option on the questionnaire create and detail forms. */
export function questionnaireStatusRadio(page: Page, name: string): Locator {
  return page
    .getByRole("radiogroup", { name: "Status" })
    .getByRole("radio", { name, exact: true });
}

/** A Subject Type option on the questionnaire create form. */
export function questionnaireSubjectTypeRadio(
  page: Page,
  name: string,
): Locator {
  return page
    .getByRole("radiogroup", { name: "Subject Type" })
    .getByRole("radio", { name, exact: true });
}

/**
 * Drives the v2 create form end-to-end: open `${basePath}/new`, type the
 * title, submit, wait for the created toast and the detail-page redirect.
 * Returns the detail page URL.
 */
export async function createQuestionnaire(
  page: Page,
  { basePath, title, status, subjectType }: CreateQuestionnaireOptions,
): Promise<string> {
  await page.goto(`${basePath}/new`);
  await page.getByRole("textbox", { name: "Title" }).pressSequentially(title);
  if (status) {
    await questionnaireStatusRadio(page, status).click();
  }
  if (subjectType) {
    await page
      .getByRole("radiogroup", { name: "Subject Type" })
      .getByRole("radio", { name: subjectType, exact: true })
      .click();
  }
  await page.getByRole("button", { name: "Save Questionnaire" }).click();
  await expectToast(page, "Questionnaire created successfully");
  await page.waitForURL(QUESTIONNAIRE_DETAIL_URL);
  return page.url();
}

/** From the detail page, opens the question builder (`…/{id}/edit`). */
export async function openQuestionBuilder(page: Page): Promise<void> {
  await page.getByRole("link", { name: "Edit Questions" }).click();
  await page.waitForURL(/\/edit$/);
}

/** createQuestionnaire + openQuestionBuilder; returns the detail page URL. */
export async function createQuestionnaireAndOpenBuilder(
  page: Page,
  options: CreateQuestionnaireOptions,
): Promise<string> {
  const detailUrl = await createQuestionnaire(page, options);
  await openQuestionBuilder(page);
  return detailUrl;
}

/**
 * Switches the questionnaire list's status filter. Each tab's radio is
 * visually hidden inside its label, so the label is what takes the click.
 */
export async function selectQuestionnaireStatusTab(
  page: Page,
  status: "Active" | "Draft" | "Retired",
): Promise<void> {
  await page
    .getByRole("radiogroup", { name: "Status" })
    .locator("label")
    .filter({ has: page.getByRole("radio", { name: status, exact: true }) })
    .click();
}

/** Picks an option (display label, or "All") in the list's subject type filter. */
export async function selectQuestionnaireSubjectType(
  page: Page,
  option: string,
): Promise<void> {
  await filterSelectButton(page, "Subject Type").click();
  await page.getByRole("menuitemradio", { name: option, exact: true }).click();
}

/** The rows of the questionnaire list (desktop table), in display order. */
export function questionnaireListRows(page: Page): Locator {
  return page.locator('[data-slot="table-body"] tr');
}

/** The title cell of each questionnaire list row, in display order. */
export function questionnaireListTitles(page: Page): Locator {
  return questionnaireListRows(page).locator("td:first-child");
}

export interface QuestionnaireListResult {
  /** Total matches across all pages. */
  count: number;
  ids: string[];
  titles: string[];
}

/**
 * Runs `action`, waits for the list request whose query has every `params`
 * entry (`null`: the key is absent), and asserts the table shows exactly the
 * rows of that response, in order — so a stale or half-rendered page fails
 * instead of being read. Returns the response's rows.
 */
export async function loadQuestionnaireListPage(
  page: Page,
  action: () => Promise<unknown>,
  params: Record<string, string | null>,
): Promise<QuestionnaireListResult> {
  const response = waitForApiList(page, "/questionnaire/", (search) =>
    Object.entries(params).every(([key, value]) =>
      value === null ? !search.has(key) : search.get(key) === value,
    ),
  );
  await action();
  const body = (await (await response).json()) as {
    count: number;
    results: { id: string; title: string }[];
  };
  const titles = body.results.map(({ title }) => title);
  await expect(questionnaireListTitles(page)).toHaveText(titles);
  return { count: body.count, ids: body.results.map(({ id }) => id), titles };
}

/** Rows per page of the questionnaire list (its `useFilters` limit). */
export const QUESTIONNAIRE_LIST_PAGE_SIZE = 15;

/**
 * The list request for the page at `offset` of the admin list fixtures
 * (Draft tab, searched by their title prefix). `extra` adds or overrides
 * query keys (`null`: the key is absent).
 */
export function adminListFixtureQuery(
  offset: number,
  extra: Record<string, string | null> = {},
): Record<string, string | null> {
  return {
    status: "draft",
    title: ADMIN_LIST_TITLE_PREFIX,
    limit: String(QUESTIONNAIRE_LIST_PAGE_SIZE),
    offset: String(offset),
    subject_type: null,
    ...extra,
  };
}

/** Opens page `listPage` of the admin list fixtures straight from the URL. */
export function openAdminListFixturePage(
  page: Page,
  listPage: number,
): Promise<QuestionnaireListResult> {
  return loadQuestionnaireListPage(
    page,
    () =>
      page.goto(
        withSearch("/admin/questionnaires", {
          status: "draft",
          search: ADMIN_LIST_TITLE_PREFIX,
          page: String(listPage),
        }),
      ),
    adminListFixtureQuery((listPage - 1) * QUESTIONNAIRE_LIST_PAGE_SIZE),
  );
}

/**
 * Asserts `current` repeats no row of `previous` pages — the list is ordered
 * by a unique key, so a row seen on one page must never show on another.
 */
export function expectNoRepeatedRows(
  previous: QuestionnaireListResult[],
  current: QuestionnaireListResult,
): void {
  const seen = new Set(previous.flatMap(({ ids }) => ids));
  const repeated = current.titles.filter((_, index) =>
    seen.has(current.ids[index]),
  );
  expect(repeated, "rows already listed on an earlier page").toEqual([]);
  expect(new Set(current.ids).size, "rows repeated within the page").toBe(
    current.ids.length,
  );
}

/**
 * Picks a valueset in the builder's SelectOrCreateValueset autocomplete.
 * The search box (Autocomplete's Base UI combobox input) only renders while
 * the picker — a popover, or a drawer on mobile — is open, so the strict
 * role + name locator can only resolve to the opened picker's input.
 */
export async function pickValuesetFromAutocomplete(
  page: Page,
  { search, optionName }: { search: string; optionName: string },
): Promise<void> {
  await page
    .getByRole("combobox")
    .filter({ hasText: "Select a value set" })
    .click();
  await page
    .getByRole("combobox", { name: "Search option...", exact: true })
    .fill(search);
  await page.getByRole("option", { name: optionName }).click();
  await expect(
    page.getByRole("combobox").filter({ hasText: optionName }),
  ).toBeVisible();
}

/**
 * The canvas block for one LEAF question on the one-scroll form renderer,
 * anchored on the `data-question-id` attribute the renderer stamps and the
 * question's exact label text. The whole questionnaire renders on one
 * scroll, so bare role queries (`spinbutton`, `Add note`, `textarea`) match
 * every question at once — scope them through this instead.
 *
 * Leaf blocks only (the `hasNot` filter drops enclosing section cards,
 * which would also satisfy `has:` through their children) and exact label
 * matching, so strict mode stays armed: two questions sharing a label fail
 * loudly instead of silently resolving to whichever renders last. Assert
 * the block's count (`toHaveCount(1)`) before building any negative
 * assertion on it — a zero-match locator passes `.not.` checks vacuously.
 */
/**
 * Clicks a question's label on the builder edit canvas. Playwright retargets a
 * label click to its control, which is inert on the edit canvas, so click the
 * card at the label's position instead.
 */
export async function clickCanvasQuestionLabel(block: Locator) {
  const label = block.locator("label").first();
  const [blockBox, labelBox] = await Promise.all([
    block.boundingBox(),
    label.boundingBox(),
  ]);
  if (!blockBox || !labelBox) throw new Error("Question label is not visible");
  await block.click({
    position: {
      x: labelBox.x - blockBox.x + Math.min(8, labelBox.width / 2),
      y: labelBox.y - blockBox.y + labelBox.height / 2,
    },
  });
}

export function questionBlock(page: Page, label: string) {
  return page
    .locator("[data-question-id]")
    .filter({ hasNot: page.locator("[data-question-id]") })
    .filter({
      has: page.locator(
        `xpath=.//label[normalize-space(.)=${JSON.stringify(label)}]`,
      ),
    });
}

/**
 * Appends a top-level question and types its title. On an empty form the
 * canvas shows "Add First Question"; once questions exist, several controls
 * carry the "Add new question" name (outline separators and footer, the
 * canvas append zone, the mobile button) — the canvas zone is addressed via
 * the labeled "Form canvas" region instead of a DOM-order-dependent
 * `.last()`.
 */
export async function addTopLevelQuestion(
  page: Page,
  title: string,
): Promise<void> {
  const addFirst = page.getByRole("button", { name: "Add First Question" });
  if (await addFirst.isVisible().catch(() => false)) {
    await addFirst.click();
  } else {
    await page
      .getByRole("region", { name: "Form canvas" })
      .getByRole("button", { name: "Add new question" })
      .click();
  }
  await page
    .getByRole("textbox", { name: "Question Title" })
    .pressSequentially(title);
}
