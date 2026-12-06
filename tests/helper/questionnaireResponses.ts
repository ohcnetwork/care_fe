import { faker } from "@faker-js/faker";
import { expect, type Locator, type Page } from "@playwright/test";
import {
  apiRequest,
  facilityRootOrganizationId,
  rolePermissionSlugs,
} from "tests/helper/roleUser";
import { getFacilityId } from "tests/support/facilityId";

/**
 * Questionnaire forms, responses and the response list, for the fill,
 * Responses tab, entered-in-error and print specs. Forms are created through
 * the API (active); responses are submitted as the admin unless `headers`
 * say otherwise.
 */

/** A UCUM unit of the fixture value set `e2e-dose-units`. */
export const MILLIGRAM = {
  system: "http://unitsofmeasure.org",
  code: "mg",
  display: "milligram",
} as const;

export interface FormQuestion {
  id: string;
  text: string;
}

/** The questions of a {@link ResponseForm}, by key. */
export type ResponseFormKey = "complaint" | "pain" | "unit";

export interface ResponseForm {
  id: string;
  slug: string;
  title: string;
  questions: Record<ResponseFormKey, FormQuestion>;
}

export interface CreateResponseFormOptions {
  title?: string;
  subjectType?: "encounter" | "patient";
  /** Makes "Chief complaint" required. */
  requireComplaint?: boolean;
  /**
   * Makes it a form of the fixture facility tagged with the facility's root
   * organization, so a non-superuser with a role there can list and open it.
   * Otherwise it is an instance form without organizations, which only
   * superusers can see.
   */
  visibleToFacilityStaff?: boolean;
}

/**
 * Creates an active form with "Chief complaint" (string), "Pain
 * score" (integer) and "Dose unit" (a choice coded from the fixture value
 * set `e2e-dose-units`).
 */
export async function createResponseForm({
  title = `Form ${faker.string.alphanumeric(10)}`,
  subjectType = "encounter",
  requireComplaint = false,
  visibleToFacilityStaff = false,
}: CreateResponseFormOptions = {}): Promise<ResponseForm> {
  const questions: Record<ResponseFormKey, FormQuestion> = {
    complaint: { id: crypto.randomUUID(), text: "Chief complaint" },
    pain: { id: crypto.randomUUID(), text: "Pain score" },
    unit: { id: crypto.randomUUID(), text: "Dose unit" },
  };
  const slug = `resp-${faker.string.alphanumeric(12).toLowerCase()}`;
  const { id } = await apiRequest<{ id: string }>("/api/v1/questionnaire/", {
    body: {
      title,
      slug,
      version: "1.0",
      description: "",
      status: "active",
      subject_type: subjectType,
      ...(visibleToFacilityStaff
        ? { auth_context: "facility", facility: getFacilityId() }
        : { auth_context: "instance" }),
      styling_metadata: {},
      organizations: [],
      actions: [],
      questions: [
        {
          id: questions.complaint.id,
          link_id: "complaint",
          text: questions.complaint.text,
          type: "string",
          required: requireComplaint,
        },
        {
          id: questions.pain.id,
          link_id: "pain",
          text: questions.pain.text,
          type: "integer",
        },
        {
          id: questions.unit.id,
          link_id: "unit",
          text: questions.unit.text,
          type: "choice",
          answer_value_set: { slug: "e2e-dose-units" },
        },
      ],
    },
  });
  if (visibleToFacilityStaff) {
    await apiRequest(
      `/api/v1/questionnaire/${id}/set_facility_organizations/`,
      {
        body: { facility_organizations: [await facilityRootOrganizationId()] },
      },
    );
  }
  return { id, slug, title, questions };
}

export interface SubmitResponseOptions {
  patientId: string;
  /** Omit for a patient-subject form. */
  encounterId?: string;
  /** Answers by key; "unit" takes a coding, e.g. {@link MILLIGRAM}. */
  answers: Partial<{
    complaint: string;
    pain: number;
    unit: { system: string; code: string; display: string };
  }>;
  /** A note per answered question. */
  notes?: Partial<Record<ResponseFormKey, string>>;
  /** Submit as another user; defaults to the admin. */
  headers?: Record<string, string>;
}

/** Submits a response to `form`, as the fill page would, and returns its id. */
export async function submitResponse(
  form: ResponseForm,
  {
    patientId,
    encounterId,
    answers,
    notes = {},
    headers,
  }: SubmitResponseOptions,
): Promise<string> {
  const results = Object.entries(answers).map(([key, value]) => {
    const note = notes[key as ResponseFormKey];
    return {
      question_id: form.questions[key as ResponseFormKey].id,
      values: [
        typeof value === "object"
          ? { coding: value }
          : { value: String(value) },
      ],
      ...(note ? { note } : {}),
    };
  });
  const { id } = await apiRequest<{ id: string }>(
    `/api/v1/questionnaire/${form.id}/submit/`,
    {
      body: {
        resource_id: encounterId ?? patientId,
        patient: patientId,
        ...(encounterId ? { encounter: encounterId } : {}),
        results,
      },
      ...(headers ? { headers } : {}),
    },
  );
  return id;
}

export interface ResponseRecord {
  id: string;
  status: string;
  encounter: string | null;
  responses: { question_id: string; values: { value?: string }[] }[];
}

/** The patient's questionnaire responses, newest first, as the admin sees them. */
export async function listResponses(
  patientId: string,
  query: Record<string, string> = {},
): Promise<ResponseRecord[]> {
  const search = new URLSearchParams({ limit: "100", ...query });
  return (
    await apiRequest<{ results: ResponseRecord[] }>(
      `/api/v1/patient/${patientId}/questionnaire_response/?${search}`,
    )
  ).results;
}

interface NamedUser {
  first_name: string;
  last_name: string;
  prefix?: string | null;
  suffix?: string | null;
  username: string;
}

/** A user's name as the response list and print show it (`formatName`). */
export function displayName(user: NamedUser): string {
  return (
    [user.prefix, user.first_name, user.last_name, user.suffix]
      .map((part) => part?.trim())
      .filter(Boolean)
      .join(" ") || user.username
  );
}

/** The admin's name, as "filed by" and "Created By" show it. */
export async function adminDisplayName(): Promise<string> {
  return displayName(
    await apiRequest<NamedUser>("/api/v1/users/getcurrentuser/"),
  );
}

/**
 * The facility Doctor role's permissions without `left`, for a custom role
 * that differs from Doctor by exactly those permissions.
 */
export async function doctorPermissionsWithout(
  ...left: string[]
): Promise<string[]> {
  const permissions = await rolePermissionSlugs("Doctor", "FACILITY");
  for (const slug of left) {
    if (!permissions.includes(slug)) {
      throw new Error(`The Doctor role no longer has ${slug}`);
    }
  }
  return permissions.filter((slug) => !left.includes(slug));
}

// ---------------------------------------------------------------------------
// The response list (encounter Responses tab, clinical history, Updates)
// ---------------------------------------------------------------------------

/**
 * The full card of a response: the Responses tab and clinical history give
 * it the element id `response-<id>`.
 */
export function responseCard(page: Page, responseId: string): Locator {
  return page.locator(`[id="response-${responseId}"]`);
}

/**
 * The Responses tab's list-panel entries (left column), in list order: one
 * button per response, named "<title> filed by <name> <time>".
 */
export function responseListEntries(page: Page): Locator {
  return page.getByRole("button", { name: / filed by / });
}

/** Cards in a plain response list (patient Updates), by the form title. */
export function updatesCard(page: Page, title: string): Locator {
  return page
    .getByRole("region", { name: "Questionnaire Responses" })
    .getByRole("listitem")
    .filter({ hasText: title });
}

/** The row of a question in a response card, with its answer. */
export function answerRow(card: Locator, question: string): Locator {
  return card.getByRole("row").filter({
    has: card.page().getByRole("cell", { name: question, exact: true }),
  });
}

/** Opens a card's More Actions menu and returns the menu. */
export async function openResponseActions(card: Locator): Promise<Locator> {
  await card.getByRole("button", { name: "More Actions" }).click();
  const menu = card.page().getByRole("menu", { name: "More Actions" });
  await expect(menu).toBeVisible();
  return menu;
}
