import { faker } from "@faker-js/faker";
import { expect, type Locator, type Page } from "@playwright/test";
import { apiList, apiRequest } from "tests/helper/api";
import { expectToast } from "tests/helper/ui";
import { getApiHeaders, getApiUrl } from "tests/helper/utils";

/**
 * Lab orders and specimens for the service request specs, against the real
 * backend. Orders and specimens are seeded through the same API calls the app
 * makes (ordering through the form and collecting through the page have their
 * own specs); the specs drive the UI only for the behaviour under test.
 *
 * Fixture lab tests (`care/fixtures/constants.py` LAB_TESTS) each have one
 * specimen requirement, one observation requirement, one charge item
 * definition, the "Bio-Chemistry Lab" location and the "Pathology Lab"
 * healthcare service.
 */

/** The location every fixture lab test is performed at. */
export const LAB_LOCATION = "Bio-Chemistry Lab";
/** The healthcare service of every fixture lab test. */
export const LAB_SERVICE = "Pathology Lab";

/** Fixture lab tests, by title. Lipid Panel's result is a quantity with ranges. */
export const LAB_TESTS = {
  lipidPanel: "Lipid Panel",
  urinalysis: "Urinalysis",
  fastingBloodGlucose: "Fasting Blood Glucose",
} as const;

export interface Coding {
  system: string;
  code: string;
  display: string;
}

export interface SpecimenRequirement {
  id: string;
  slug: string;
  title: string;
  type_collected?: Coding | null;
  type_tested?: {
    container?: { cap?: Coding | null; description?: string | null } | null;
  } | null;
}

export interface ObservationRequirement {
  id: string;
  slug: string;
  title: string;
  permitted_data_type: string;
  permitted_unit?: Coding | null;
}

export interface ActivityDefinition {
  id: string;
  slug: string;
  title: string;
  classification: string;
  code: Coding;
  body_site: Coding | null;
  locations: { id: string; name: string }[];
  specimen_requirements: SpecimenRequirement[];
  observation_result_requirements: ObservationRequirement[];
  diagnostic_report_codes: Coding[];
}

export interface SpecimenRead {
  id: string;
  accession_identifier: string;
  status: string;
  specimen_definition?: { id: string } | null;
  processing: { description: string }[];
  collection?: { quantity?: { value: string } | null } | null;
}

export interface ServiceRequestRead {
  id: string;
  title: string;
  status: string;
  priority: string;
  note: string | null;
  specimens: SpecimenRead[];
  diagnostic_reports: { id: string; status: string }[];
  encounter: { id: string; patient: { id: string; name: string } };
}

export interface LabOrder {
  id: string;
  title: string;
  facilityId: string;
  encounterId: string;
  definition: ActivityDefinition;
}

function slugify(title: string) {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

const definitions = new Map<string, Promise<ActivityDefinition>>();

/** Reads a fixture lab test's activity definition by its title. */
export function getActivityDefinition(
  facilityId: string,
  title: string,
): Promise<ActivityDefinition> {
  const key = `${facilityId}:${title}`;
  if (!definitions.has(key)) {
    definitions.set(
      key,
      apiRequest<ActivityDefinition>(
        "GET",
        `/api/v1/facility/${facilityId}/activity_definition/f-${facilityId}-${slugify(title)}/`,
      ),
    );
  }
  return definitions.get(key)!;
}

let adminId: Promise<string> | undefined;

/** The admin's user id (the user of `tests/.auth/user.json`). */
export function adminUserId(): Promise<string> {
  adminId ??= apiRequest<{ id: string }>(
    "GET",
    "/api/v1/users/getcurrentuser/",
  ).then(({ id }) => id);
  return adminId;
}

/**
 * Orders a fixture lab test for an encounter, as the admin, through the call
 * the Service Request form makes (`apply_activity_definition`), so the
 * request gets its locations and charge items like an order from the form.
 */
export async function orderLabTest(
  facilityId: string,
  encounterId: string,
  title: string = LAB_TESTS.lipidPanel,
  options: OrderOptions = {},
): Promise<LabOrder> {
  return orderActivityDefinition(
    facilityId,
    encounterId,
    await getActivityDefinition(facilityId, title),
    options,
  );
}

interface OrderOptions {
  priority?: string;
  note?: string | null;
  patientInstruction?: string | null;
}

/**
 * Orders an activity definition (for example one the spec created, see
 * `labTest.ts`) for an encounter, as `orderLabTest` does.
 */
export async function orderActivityDefinition(
  facilityId: string,
  encounterId: string,
  definition: ActivityDefinition,
  {
    priority = "routine",
    note = null,
    patientInstruction = null,
  }: OrderOptions = {},
): Promise<LabOrder> {
  const created = await apiRequest<{ id: string }>(
    "POST",
    `/api/v1/facility/${facilityId}/service_request/apply_activity_definition/`,
    {
      activity_definition: definition.slug,
      encounter: encounterId,
      service_request: {
        title: definition.title,
        status: "active",
        intent: "order",
        priority,
        category: definition.classification,
        do_not_perform: false,
        note,
        code: definition.code,
        body_site: definition.body_site,
        occurance: null,
        patient_instruction: patientInstruction,
        requester: await adminUserId(),
        locations: definition.locations.map(({ id }) => id),
      },
    },
  );
  return {
    id: created.id,
    title: definition.title,
    facilityId,
    encounterId,
    definition,
  };
}

export function getServiceRequest(
  facilityId: string,
  serviceRequestId: string,
): Promise<ServiceRequestRead> {
  return apiRequest(
    "GET",
    `/api/v1/facility/${facilityId}/service_request/${serviceRequestId}/`,
  );
}

/** POSTs to an action that answers 204 No Content, as the admin. */
async function postAction(path: string, body: unknown = {}) {
  const response = await fetch(`${getApiUrl()}${path}`, {
    method: "POST",
    headers: getApiHeaders(),
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(
      `POST ${path} failed: ${response.status} — ${await response.text()}`,
    );
  }
}

/** Completes a request through the API (the request page's own complete PATCH has its spec). */
export function completeServiceRequestViaApi(
  facilityId: string,
  serviceRequestId: string,
) {
  return postAction(
    `/api/v1/facility/${facilityId}/service_request/${serviceRequestId}/complete/`,
  );
}

/** A unique accession ID, long enough for the lab's scan lookup. */
export function newSpecimenId(): string {
  return `E2E${faker.string.alphanumeric(9).toUpperCase()}`;
}

/**
 * Collects the order's first specimen through the API, as Collect on the
 * request page does. Returns the specimen.
 */
export async function collectSpecimenViaApi(
  order: LabOrder,
  accessionIdentifier: string = newSpecimenId(),
): Promise<SpecimenRead> {
  const [requirement] = order.definition.specimen_requirements;
  return apiRequest(
    "POST",
    `/api/v1/facility/${order.facilityId}/service_request/${order.id}/create_specimen_from_definition/`,
    {
      specimen_definition: requirement.id,
      specimen: {
        status: "available",
        specimen_type: requirement.type_collected,
        accession_identifier: accessionIdentifier,
        received_time: null,
        note: null,
        collection: {
          method: null,
          collected_date_time: new Date().toISOString(),
          quantity: null,
          procedure: null,
          body_site: null,
          fasting_status_codeable_concept: null,
          fasting_status_duration: null,
          collector: await adminUserId(),
        },
        processing: [],
        condition: [],
      },
    },
  );
}

/** The location's id, by name (defaults to the lab every fixture test uses). */
export async function locationIdByName(
  facilityId: string,
  name: string = LAB_LOCATION,
): Promise<string> {
  const locations = await apiList<{ id: string; name: string }>(
    `/api/v1/facility/${facilityId}/location/?name=${encodeURIComponent(name)}&limit=50`,
  );
  const location = locations.find((item) => item.name === name);
  if (!location) throw new Error(`No location named "${name}"`);
  return location.id;
}

/** The request page, under the facility or under a location. */
export function serviceRequestPath(
  facilityId: string,
  serviceRequestId: string,
  locationId?: string,
): string {
  return locationId
    ? `/facility/${facilityId}/locations/${locationId}/service_requests/${serviceRequestId}`
    : `/facility/${facilityId}/service_requests/${serviceRequestId}`;
}

/** The request card at the top of the request page, named by its title. */
export function requestCard(page: Page, title: string): Locator {
  return page.getByRole("region", { name: title, exact: true });
}

/** The Specimens section of the request page. */
export function specimensSection(page: Page): Locator {
  return page.locator("section").filter({
    has: page.getByRole("heading", { name: "Specimens", exact: true }),
  });
}

/** Opens a request page and waits for its title. */
export async function openServiceRequest(
  page: Page,
  order: Pick<LabOrder, "facilityId" | "id" | "title">,
  locationId?: string,
) {
  await page.goto(serviceRequestPath(order.facilityId, order.id, locationId));
  await expect(requestCard(page, order.title)).toBeVisible();
}

/**
 * Collects the first tube still to collect on the request page: types the
 * scanned ID and the quantity, and clicks Collect.
 */
export async function collectOnPage(
  page: Page,
  { specimenId, quantity = "2" }: { specimenId: string; quantity?: string },
) {
  const specimens = specimensSection(page);
  await specimens
    .getByRole("textbox", { name: "Specimen ID", exact: true })
    .first()
    .fill(specimenId);
  await specimens
    .getByRole("spinbutton", { name: "Quantity", exact: true })
    .first()
    .fill(quantity);
  const collected = expectToast(page, "Specimen collected");
  await specimens
    .getByRole("button", { name: "Collect", exact: true })
    .first()
    .click();
  await collected;
}
