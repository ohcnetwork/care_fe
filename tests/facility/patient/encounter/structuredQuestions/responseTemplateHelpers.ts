import { faker } from "@faker-js/faker";
import { expect, type Locator, type Page } from "@playwright/test";
import fs from "fs";
import path from "path";
import type { Coding } from "tests/helper/medication";
import {
  createFacilityQuestionnaireViaApi,
  questionBlock,
} from "tests/helper/questionnaireV2";
import { apiRequest, facilityRootOrganizationId } from "tests/helper/roleUser";
import { waitForApiList } from "tests/helper/searchParams";
import { getFacilityId } from "tests/support/facilityId";

/**
 * Seeding and panel helpers for the questionnaire response template specs
 * (docs: "Create / Apply / Update or delete a response template").
 *
 * Templates belong to a questionnaire (by slug) and a facility. Each spec
 * makes its own questionnaire, so its panels list only its own templates.
 * Who sees a template: its creator, the users in its `users` list and the
 * members of its departments (`facility_organizations`, direct membership
 * only; care/emr/api/viewsets/questionnaire_response_template.py).
 */

export const MEDICATION_QUESTION = "Medication Request";
export const SERVICE_REQUEST_QUESTION = "Service Request";

const SNOMED = "http://snomed.info/sct";

/** The facility's fixture users the template specs sign in as. */
export const NURSE_USERNAME = "care-nurse";

export interface TemplateQuestionnaire {
  id: string;
  slug: string;
  title: string;
}

/**
 * An active facility encounter questionnaire with a Medication Request and
 * a Service Request question. Created with its questions in one request: a
 * questionnaire whose questions changed has older versions with the same
 * slug, and the template API then cannot create templates for it.
 */
export async function createTemplateQuestionnaire(): Promise<TemplateQuestionnaire> {
  const slug = `e2e-templates-${faker.string.alphanumeric(10).toLowerCase()}`;
  const structured = (linkId: string, text: string, type: string) => ({
    id: crypto.randomUUID(),
    link_id: linkId,
    text,
    type: "structured",
    structured_type: type,
  });
  const created = await createFacilityQuestionnaireViaApi({
    facilityId: getFacilityId(),
    title: `E2E Templates ${slug}`,
    slug,
    questions: [
      structured("medications", MEDICATION_QUESTION, "medication_request"),
      structured("orders", SERVICE_REQUEST_QUESTION, "service_request"),
    ],
  });
  return { id: created.id, slug: created.slug, title: created.title };
}

/** A medication as a template stores it: 1 tablet twice a day for 5 days. */
export function templateMedication(medicine: Coding) {
  return {
    status: "active",
    intent: "order",
    category: "inpatient",
    priority: "routine",
    do_not_perform: false,
    medication: { system: SNOMED, ...medicine },
    authored_on: new Date().toISOString(),
    dosage_instruction: [
      {
        as_needed_boolean: false,
        timing: {
          code: {
            system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
            code: "BID",
            display: "Two times a day",
          },
          repeat: {
            frequency: 2,
            period: "1",
            period_unit: "d",
            bounds_duration: { value: "5", unit: "d" },
          },
        },
        dose_and_rate: {
          type: "ordered",
          dose_quantity: {
            value: "1",
            unit: {
              system: "http://unitsofmeasure.org",
              code: "{tbl}",
              display: "tablets",
            },
          },
        },
      },
    ],
  };
}

/** How the expanded template lists a {@link templateMedication}. */
export function templateMedicationLabel(medicine: Coding): string {
  return `${medicine.display} 1 tablets • 1-0-1 (Twice a day) • 5 days`;
}

export interface ActivityDefinitionRef {
  slug: string;
  title: string;
  code: Coding;
  classification: string;
}

/** An active activity definition of the facility, found by its exact title (read only). */
export async function activeActivityDefinition(
  title: string,
): Promise<ActivityDefinitionRef> {
  const { results } = await apiRequest<{ results: ActivityDefinitionRef[] }>(
    `/api/v1/facility/${getFacilityId()}/activity_definition/?status=active&title=${encodeURIComponent(title)}&limit=50`,
  );
  const found = results.find((definition) => definition.title === title);
  if (!found) throw new Error(`Active activity definition not found: ${title}`);
  return found;
}

/** A service request as a template stores it. */
export function templateServiceRequest(definition: ActivityDefinitionRef) {
  return {
    slug: definition.slug,
    service_request: {
      title: definition.title,
      status: "active",
      intent: "order",
      priority: "routine",
      category: definition.classification,
      code: definition.code,
      do_not_perform: false,
    },
  };
}

export interface SeededTemplate {
  id: string;
  name: string;
}

/**
 * Creates a template of `questionnaireSlug` in the fixture facility, as the
 * admin (its creator). `users` are usernames who also see it; with
 * `shareWithRoot` the facility's root organization ("Administration"),
 * where the nurse and staff fixture users hold their roles, sees it too.
 */
export async function seedTemplate({
  questionnaireSlug,
  name,
  description = "",
  medications = [],
  activityDefinitions = [],
  users = [],
  shareWithRoot = false,
}: {
  questionnaireSlug: string;
  name: string;
  description?: string;
  medications?: Coding[];
  activityDefinitions?: ActivityDefinitionRef[];
  users?: string[];
  shareWithRoot?: boolean;
}): Promise<SeededTemplate> {
  const facilityId = getFacilityId();
  const created = await apiRequest<{ id: string }>(
    "/api/v1/questionnaire_response_template/",
    {
      body: {
        name,
        description,
        questionnaire: questionnaireSlug,
        facility: facilityId,
        template_data: {
          ...(medications.length > 0 && {
            medication_request: medications.map(templateMedication),
          }),
          ...(activityDefinitions.length > 0 && {
            activity_definition: activityDefinitions.map(
              templateServiceRequest,
            ),
          }),
        },
        users,
        facility_organizations: shareWithRoot
          ? [await facilityRootOrganizationId(facilityId)]
          : [],
      },
    },
  );
  return { id: created.id, name };
}

/** A template as the retrieve API returns it. */
export interface TemplateRecord {
  id: string;
  name: string;
  description: string;
  template_data: {
    medication_request?: { medication?: Coding | null }[];
    activity_definition?: { slug: string }[];
  };
  users: { username: string }[];
  facility_organizations: { id: string; name: string }[];
}

/** API headers of the user signed in by a storage state, e.g. `tests/.auth/nurse.json`. */
export function storageStateHeaders(file: string): Record<string, string> {
  const state = JSON.parse(fs.readFileSync(path.resolve(file), "utf-8")) as {
    origins?: { localStorage: { name: string; value: string }[] }[];
  };
  const token = state.origins?.[0]?.localStorage.find(
    (item) => item.name === "care_access_token",
  )?.value;
  if (!token) throw new Error(`No access token in ${file}`);
  return {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
}

/** The templates named exactly `name` that the user of `headers` can see. */
export async function findTemplates(
  name: string,
  headers: Record<string, string>,
): Promise<TemplateRecord[]> {
  const { results } = await apiRequest<{
    results: { id: string; name: string }[];
  }>(
    `/api/v1/questionnaire_response_template/?facility=${getFacilityId()}&name=${encodeURIComponent(name)}`,
    { headers },
  );
  return Promise.all(
    results
      .filter((item) => item.name === name)
      .map((item) =>
        apiRequest<TemplateRecord>(
          `/api/v1/questionnaire_response_template/${item.id}/`,
          { headers },
        ),
      ),
  );
}

/** The fill page of `questionnaireId` in an encounter. */
export function fillPageUrl(
  patientId: string,
  encounterId: string,
  questionnaireId: string,
): string {
  return `/facility/${getFacilityId()}/patient/${patientId}/encounter/${encounterId}/questionnaire/${questionnaireId}`;
}

export function medicationQuestion(page: Page): Locator {
  return questionBlock(page, MEDICATION_QUESTION);
}

export function serviceRequestQuestion(page: Page): Locator {
  return questionBlock(page, SERVICE_REQUEST_QUESTION);
}

/** The question's Templates button; its name ends with the item count when there are items. */
export function templatesButton(question: Locator): Locator {
  return question.getByRole("button", { name: /^Templates/ });
}

/** Opens the question's Response Templates panel and returns it. */
export async function openTemplates(
  page: Page,
  question: Locator,
): Promise<Locator> {
  await templatesButton(question).click();
  const panel = page.getByRole("dialog", { name: "Response Templates" });
  await expect(panel).toBeVisible();
  return panel;
}

/**
 * Types in the panel's search box and waits for that search to load. The
 * panel keeps its search while it is closed and opened again; if the box
 * already holds `name`, its results are already listed (or loading on open).
 */
export async function searchTemplates(
  page: Page,
  panel: Locator,
  name: string,
): Promise<void> {
  const box = panel.getByRole("textbox", { name: "Search templates" });
  if ((await box.inputValue()) === name) return;
  const searched = waitForApiList(
    page,
    "/questionnaire_response_template/",
    (params) => params.get("name") === name,
  );
  await box.fill(name);
  await searched;
}

/** The empty state of a search that matches no visible template. */
export function noMatchingTemplates(panel: Locator): Locator {
  return panel.getByText("No templates match your search criteria.");
}

/** A template in the panel, by its exact name. */
export function templateCard(panel: Locator, name: string): Locator {
  return panel.locator('[data-slot="collapsible"]').filter({
    has: panel.page().getByRole("heading", { level: 4, name, exact: true }),
  });
}

/** Expands a template (a click on its name) to list its items. */
export async function expandTemplate(card: Locator): Promise<void> {
  await card.getByRole("heading", { level: 4 }).click();
  await expect(
    card.locator('[data-slot="collapsible-trigger"]'),
  ).toHaveAttribute("aria-expanded", "true");
}

// The edit and delete icons and the cross next to an item in the template
// forms are icon-only buttons with no accessible name, so they are found by
// their lucide icon or by the item they sit next to.

export function editTemplateButton(card: Locator): Locator {
  return card.locator("button:has(svg.lucide-square-pen)");
}

export function deleteTemplateButton(card: Locator): Locator {
  return card.locator("button:has(svg.lucide-trash-2)");
}

/** The cross next to `item` under "Medications/Activity definitions to include". */
export function removeItemButton(form: Locator, item: string): Locator {
  return form
    .getByText(item, { exact: true })
    .locator("xpath=..")
    .getByRole("button");
}
