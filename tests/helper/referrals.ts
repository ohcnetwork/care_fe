import { faker } from "@faker-js/faker";
import { expect, type APIRequestContext } from "@playwright/test";
import { createTestEncounter } from "tests/helper/encounter";
import { createTestPatient } from "tests/helper/patient";
import { adminApiHeaders, apiBaseUrl } from "tests/helper/questionnaireV2";
import { getFacilityId } from "tests/support/facilityId";

/** A code from a value set, as the API takes it. */
export interface Coding {
  system: string;
  code: string;
  display: string;
}

/**
 * Practitioner roles from the care-team role value set
 * (`system-practitioner-role-code`), for default care teams and assignees.
 */
export const PRACTITIONER_ROLES = {
  cardiologist: {
    system: "http://snomed.info/sct",
    code: "17561000",
    display: "Cardiologist",
  },
  medicalPractitioner: {
    system: "http://snomed.info/sct",
    code: "158965000",
    display: "Medical practitioner",
  },
} as const satisfies Record<string, Coding>;

export type ReferralStatusValue =
  "draft" | "pending" | "in_progress" | "completed" | "cancelled" | "rejected";

/** A referral form (questionnaire) with its one required text question. */
export interface ReferralForm {
  id: string;
  title: string;
  questionId: string;
  /** The question's text, as the form shows it. */
  label: string;
}

// The creation UI has its own workflow test. These fixtures let the management
// and record-sharing journeys begin at a persisted referral with real forms.
export interface ReferralFixtureOptions {
  facilityId?: string;
  /**
   * The referral's patient and encounter (pass both). Default: a new
   * patient with an encounter in `facilityId`, so the fixture patient does
   * not gather every test's referrals.
   */
  patientId?: string;
  encounterId?: string;
  destinationFacilityId?: string;
  destinationDepartmentId?: string;
  /**
   * A government organization: the availability becomes an organization
   * destination instead of a facility or department one.
   */
  destinationOrganizationId?: string;
  createHeaders?: Record<string, string>;
  /** Active request forms mapped to the availability. Defaults to 1. */
  requestForms?: number;
  /** Active response forms mapped to the availability. Defaults to 1. */
  responseForms?: number;
  /** The availability's default care team, copied to each new referral. */
  careTeam?: { userId: string; role: Coding }[];
  /** `false` makes a restricted destination. Defaults to public. */
  isPublic?: boolean;
}

async function postJson<T>(
  request: APIRequestContext,
  path: string,
  data: unknown,
  headers = adminApiHeaders(),
): Promise<T> {
  const response = await request.post(`${apiBaseUrl()}${path}`, {
    headers,
    data,
  });
  expect(response.ok(), (await response.text()).slice(0, 2000)).toBeTruthy();
  return (await response.json()) as T;
}

/**
 * Creates an active referral form (subject type Referral) with one required
 * text question, or with `questions` when given.
 */
export async function createReferralForm(
  request: APIRequestContext,
  {
    title,
    label,
    slug = `referral-form-${faker.string.alphanumeric(10).toLowerCase()}`,
    questions,
  }: {
    title: string;
    label: string;
    slug?: string;
    questions?: Record<string, unknown>[];
  },
): Promise<ReferralForm> {
  const formQuestions = questions ?? [
    {
      id: faker.string.uuid(),
      link_id: "assessment",
      text: label,
      type: "string",
      required: true,
    },
  ];
  const form = await postJson<{ id: string; title: string }>(
    request,
    "/api/v1/questionnaire/",
    {
      auth_context: "instance",
      slug,
      title,
      description: "Referral workflow form",
      status: "active",
      subject_type: "referral",
      actions: [],
      questions: formQuestions,
    },
  );
  // The form's first question, so a response answers a question it has
  const questionId = String(formQuestions[0].id);
  return { id: form.id, title: form.title, questionId, label };
}

export async function createReferralAvailabilityFixture(
  request: APIRequestContext,
  options: ReferralFixtureOptions = {},
) {
  const suffix = `${Date.now().toString(36)}${faker.string.alphanumeric(4).toLowerCase()}`;
  const facilityId = options.facilityId ?? getFacilityId();
  const patientId =
    options.patientId ?? (await createTestPatient("Referral patient"));
  const encounterId =
    options.encounterId ?? (await createTestEncounter(facilityId, patientId));
  const responseTitle = `Specialist response ${suffix}`;
  const responseLabel = `Recommendation ${suffix}`;
  const requestForms: ReferralForm[] = [];
  for (let index = 0; index < (options.requestForms ?? 1); index++) {
    requestForms.push(
      await createReferralForm(request, {
        title: index ? `Intake ${index + 1} ${suffix}` : `Intake ${suffix}`,
        slug: index ? `intake-${index + 1}-${suffix}` : `intake-${suffix}`,
        label: index
          ? `Additional detail ${index + 1} ${suffix}`
          : "Referral reason",
      }),
    );
  }
  const responseForms: ReferralForm[] = [];
  for (let index = 0; index < (options.responseForms ?? 1); index++) {
    responseForms.push(
      await createReferralForm(request, {
        title: index
          ? `Specialist response ${index + 1} ${suffix}`
          : responseTitle,
        slug: index ? `reply-${index + 1}-${suffix}` : `reply-${suffix}`,
        label: index ? `Recommendation ${index + 1} ${suffix}` : responseLabel,
      }),
    );
  }
  const destination = options.destinationOrganizationId
    ? {
        entity_type: "external_organization",
        external_organization: options.destinationOrganizationId,
      }
    : {
        entity_type: options.destinationDepartmentId
          ? "internal_organization"
          : "facility",
        facility: options.destinationFacilityId ?? facilityId,
        ...(options.destinationDepartmentId && {
          internal_organization: options.destinationDepartmentId,
        }),
      };
  const availability = await postJson<{ id: string; name: string }>(
    request,
    "/api/v1/referral_availability/",
    {
      name: `Specialist service ${suffix}`,
      description: "Referral management test",
      status: "active",
      is_public: options.isPublic ?? true,
      referral_type: "consultation",
      ...destination,
      care_team: (options.careTeam ?? []).map(({ userId, role }) => ({
        user_id: userId,
        role,
      })),
      questionnaires: [
        ...requestForms.map((form) => ({
          questionnaire: form.id,
          questionnaire_type: "request",
        })),
        ...responseForms.map((form) => ({
          questionnaire: form.id,
          questionnaire_type: "response",
        })),
      ],
    },
  );
  const title = `Referral workflow ${suffix}`;
  const [intake] = requestForms;
  return {
    suffix,
    facilityId,
    patientId,
    encounterId,
    availabilityId: availability.id,
    availabilityName: availability.name,
    title,
    responseTitle,
    responseLabel,
    requestFormId: intake?.id,
    requestFormTitle: intake?.title,
    requestQuestionId: intake?.questionId,
    requestForms,
    responseForms,
  };
}

export type ReferralAvailabilityFixture = Awaited<
  ReturnType<typeof createReferralAvailabilityFixture>
>;

/**
 * Sends a referral to the fixture's availability through the API, answering
 * its first request form. The title defaults to the fixture's.
 */
export async function sendReferral(
  request: APIRequestContext,
  fixture: ReferralAvailabilityFixture,
  {
    title = fixture.title,
    note = "",
    headers = adminApiHeaders(),
  }: { title?: string; note?: string; headers?: Record<string, string> } = {},
) {
  const [form] = fixture.requestForms;
  const referral = await postJson<{ id: string }>(
    request,
    "/api/v1/referral/",
    {
      availability: fixture.availabilityId,
      patient: fixture.patientId,
      encounter: fixture.encounterId,
      title,
      note,
      questionnaire: form.id,
      questionnaire_response: {
        results: [
          {
            question_id: form.questionId,
            values: [{ value: "Specialist assessment requested" }],
          },
        ],
      },
    },
    headers,
  );
  return {
    referralId: referral.id,
    title,
    path: `/referrals/${referral.id}`,
  };
}

export async function createReferralFixture(
  request: APIRequestContext,
  options: ReferralFixtureOptions = {},
) {
  const fixture = await createReferralAvailabilityFixture(request, options);
  const { referralId, path } = await sendReferral(request, fixture, {
    headers: options.createHeaders,
  });
  return { ...fixture, referralId, path };
}

/** Changes a referral's status through the API, as the admin. */
export async function setReferralStatus(
  request: APIRequestContext,
  referralId: string,
  status: ReferralStatusValue,
) {
  const response = await request.patch(
    `${apiBaseUrl()}/api/v1/referral/${referralId}/`,
    { headers: adminApiHeaders(), data: { status } },
  );
  expect(response.ok(), await response.text()).toBeTruthy();
}

/** Saves an answer to a referral form (request or response) through the API. */
export async function addReferralFormResponse(
  request: APIRequestContext,
  referralId: string,
  form: ReferralForm,
  answer: string,
) {
  return postJson<{ id: string }>(
    request,
    `/api/v1/referral/${referralId}/questionnaire_responses/`,
    {
      questionnaire: form.id,
      questionnaire_response: {
        results: [
          { question_id: form.questionId, values: [{ value: answer }] },
        ],
      },
    },
  );
}

/** Changes a referral availability through the API (PATCH), as the admin. */
export async function updateReferralAvailability(
  request: APIRequestContext,
  availabilityId: string,
  data: Record<string, unknown>,
) {
  const response = await request.patch(
    `${apiBaseUrl()}/api/v1/referral_availability/${availabilityId}/`,
    { headers: adminApiHeaders(), data },
  );
  expect(response.ok(), await response.text()).toBeTruthy();
}

/**
 * Retires a questionnaire through the API, keeping its questions, so its
 * referral mappings remain but are no longer offered.
 */
export async function retireQuestionnaire(
  request: APIRequestContext,
  questionnaireId: string,
) {
  const url = `${apiBaseUrl()}/api/v1/questionnaire/${questionnaireId}/`;
  const current = await request.get(url, { headers: adminApiHeaders() });
  expect(current.ok(), await current.text()).toBeTruthy();
  const form = (await current.json()) as Record<string, unknown>;
  const response = await request.put(url, {
    headers: adminApiHeaders(),
    data: {
      slug: form.slug,
      title: form.title,
      description: form.description,
      subject_type: form.subject_type,
      styling_metadata: form.styling_metadata,
      questions: form.questions,
      status: "retired",
    },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
}
