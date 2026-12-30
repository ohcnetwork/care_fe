import { faker } from "@faker-js/faker";
import { expect, type Locator, type Page } from "tests/test";

import type { Classification } from "@/types/emr/activityDefinition/activityDefinition";

import { apiRequest } from "tests/helper/api";
import {
  createResourceCategory,
  type SeededDefinition,
} from "tests/helper/billing";
import { BODY_SITES } from "tests/helper/commonConstants";
import { questionBlock } from "tests/helper/questionnaireV2";
import {
  closeAnyOpenPopovers,
  expectToast,
  locationTrigger,
  selectFromCategoryPicker,
  selectFromCommand,
  selectFromLocationMultiSelect,
  selectFromRequirements,
  selectFromValueSet,
} from "tests/helper/ui";
import { expectedSlug } from "tests/helper/utils";

export const RESOURCE_CATEGORY_SLUG = "lab-tests-activity-definition";

export const RESOURCE_CATEGORY_NAME = "Lab Tests";

export const ACTIVITY_DEFINITION_CODES = [
  "Fluoroscopic venography of left limb with contrast",
  "Post-exposure herpesvirus infection prophylaxis",
  "Percutaneous ligation of left atrial appendage",
  "Mepolizumab therapy",
  "Toilet and suture of wound",
  "Canakinumab therapy",
  "Urinary tract infection prophylaxis",
  "Anifrolumab therapy",
  "Open excision of left atrial appendage",
  "Voclosporin therapy",
];

export const SPECIMEN_DEFINITIONS = [
  "Urinalysis Specimen",
  "Lipid Panel Blood Specimen",
  "CBC Blood Specimen",
  "Blood Glucose Test Specimen",
];

export const OBSERVATION_REQUIREMENTS = [
  "Urinalysis Observation",
  "Lipid Panel Observation",
  "Complete Blood Count",
  "Fasting Blood Glucose",
];

export const LOCATIONS = ["Pharmacy", "Bio-Chemistry Lab"];

export const DIAGNOSTIC_REPORT_CODES = [
  "Acyclovir [Susceptibility]",
  "Amdinocillin [Susceptibility] by Serum bactericidal titer",
  "Cefoperazone [Susceptibility] by Minimum inhibitory concentration (MIC)",
  "DBG Ab [Presence] in Serum or Plasma from Blood product unit",
  "R wave duration in lead AVR",
  "Health informatics pioneer and the father of LOINC",
  "Health informatics pioneer and cofounder of LOINC",
  "Specimen care is maintained",
  "Team communication is maintained throughout care",
  "Demonstrates knowledge of the expected psychosocial responses to the procedure",
];

export const CHARGE_ITEM_CATEGORIES = ["Lab Tests"];

export const CHARGE_ITEM_DEFINITIONS = [
  "Urinalysis Test",
  "Lipid Panel Test",
  "Complete Blood Count (CBC) Test",
  "Fasting Blood Glucose Test",
];

export const HEALTHCARE_SERVICES = ["Pathology Lab"];

export const STATUS_OPTIONS = [
  "Active",
  "Draft",
  "Retired",
  "Unknown",
] as const;

export const CLASSIFICATION_OPTIONS = [
  "Laboratory",
  "Imaging",
  "Procedure",
  "Counselling",
  "Education",
] as const;

interface ActivityDefinitionData {
  title: string;
  slug: string;
  description: string;
  usage: string;
  status: string;
  classification: string;
  derivedFromUri?: string;
  resourceCategoryName: string;
  code: string;
  bodySite?: string;
  specimen?: string;
  observation?: string;
  chargeItemCategory?: string;
  chargeItem?: string;
  location?: string;
  diagnosticReportCode?: string;
  healthcareService?: string;
}

export function generateActivityDefinitionData(
  allFields: boolean = false,
): ActivityDefinitionData {
  // Unique: the slug comes from the title, and product names repeat.
  const title = `${faker.commerce.productName()} ${faker.string.alphanumeric(6)}`;
  const data = {
    title,
    slug: expectedSlug(title),
    resourceCategoryName: RESOURCE_CATEGORY_NAME,
    description: faker.commerce.productDescription(),
    usage: faker.lorem.sentences(2),
    status: faker.helpers.arrayElement(STATUS_OPTIONS),
    classification: faker.helpers.arrayElement(CLASSIFICATION_OPTIONS),
    code: faker.helpers.arrayElement(ACTIVITY_DEFINITION_CODES),
  };

  if (allFields) {
    return {
      ...data,
      derivedFromUri: faker.internet.url(),
      bodySite: faker.helpers.arrayElement(BODY_SITES),
      specimen: faker.helpers.arrayElement(SPECIMEN_DEFINITIONS),
      observation: faker.helpers.arrayElement(OBSERVATION_REQUIREMENTS),
      chargeItemCategory: faker.helpers.arrayElement(CHARGE_ITEM_CATEGORIES),
      chargeItem: faker.helpers.arrayElement(CHARGE_ITEM_DEFINITIONS),
      location: faker.helpers.arrayElement(LOCATIONS),
      diagnosticReportCode: faker.helpers.arrayElement(DIAGNOSTIC_REPORT_CODES),
      healthcareService: faker.helpers.arrayElement(HEALTHCARE_SERVICES),
    };
  }

  return data;
}

/** This worker's top-level category for the form categories, per facility. */
const formCategoryParents = new Map<string, Promise<SeededDefinition>>();

/**
 * A new category for a definition created through the form, so the specs
 * never add definitions to the fixture "Lab Tests", whose first page other
 * specs read. It sits under a top-level category of this worker, so the
 * top-level list grows by one category per worker, not one per definition.
 */
async function createFormCategory(
  facilityId: string,
): Promise<SeededDefinition> {
  let parent = formCategoryParents.get(facilityId);
  if (!parent) {
    parent = createActivityDefinitionCategory(
      facilityId,
      `E2E Form definitions ${faker.string.alphanumeric(8)}`,
    );
    formCategoryParents.set(facilityId, parent);
  }
  return createActivityDefinitionCategory(
    facilityId,
    `E2E Lab tests ${faker.string.alphanumeric(8)}`,
    (await parent).slug,
  );
}

/**
 * Helper function to create an Activity Definition via UI, in a new
 * category of its own
 * @param page - Playwright page object
 * @param facilityId - Facility ID where the AD will be created
 * @param allFields - Whether to create the AD with all fields
 * @param overrides - Overrides for the AD data (status and classification)
 * @returns Object containing the created AD data and its category's slug
 */
export async function createActivityDefinition(
  page: Page,
  facilityId: string,
  allFields: boolean = false,
  overrides: Partial<
    Pick<ActivityDefinitionData, "status" | "classification">
  > = {},
): Promise<ActivityDefinitionData & { categorySlug: string }> {
  const category = await createFormCategory(facilityId);
  const data = {
    ...generateActivityDefinitionData(allFields),
    resourceCategoryName: category.title,
    categorySlug: category.slug,
    ...overrides,
  };

  await page.goto(
    `/facility/${facilityId}/settings/activity_definitions/categories/${category.slug}/new`,
  );

  await page.getByLabel(/title.*\*/i).fill(data.title);
  await expect(page.getByLabel(/slug/i)).toHaveValue(data.slug);

  await page.getByLabel(/description.*\*/i).fill(data.description);
  await page.getByLabel(/usage.*\*/i).fill(data.usage);

  await page.getByLabel(/^status$/i).click();
  await page.getByRole("option", { name: data.status }).click();

  await page.getByRole("combobox", { name: /^category\s*\*$/i }).click();
  await page
    .getByRole("option", {
      name: data.classification,
    })
    .click();

  await expect(page.getByText(data.resourceCategoryName)).toBeVisible();

  await page.getByLabel(/^kind$/i).click();
  await page.getByRole("option", { name: /service request/i }).click();

  const codeCombobox = page.getByRole("combobox", { name: /^code/i });
  await selectFromValueSet(page, codeCombobox, {
    search: data.code,
  });

  if (allFields) {
    await page.getByLabel(/^derived from uri$/i).fill(data.derivedFromUri!);

    const bodySite = page.getByRole("combobox", { name: /body site/i });
    await selectFromValueSet(page, bodySite, {
      search: data.bodySite!,
    });

    const specimenTrigger = page
      .getByRole("combobox")
      .filter({ hasText: /select specimen requirements/i });
    await specimenTrigger.scrollIntoViewIfNeeded();
    await selectFromRequirements(page, specimenTrigger, {
      search: data.specimen!,
    });
    await closeAnyOpenPopovers(page);

    const obsTrigger = page
      .getByRole("combobox")
      .filter({ hasText: /select observation requirements/i });
    await selectFromRequirements(page, obsTrigger, {
      search: data.observation!,
    });
    await closeAnyOpenPopovers(page);

    const chargePicker = page
      .getByRole("combobox")
      .filter({ hasText: /select.*charge item/i });
    await selectFromCategoryPicker(page, chargePicker, {
      navigateCategories: [data.chargeItemCategory!],
      search: data.chargeItem!,
      closeAfterSelect: true,
    });

    const healthcareServiceTrigger = page
      .getByRole("combobox")
      .filter({ hasText: /select.*healthcare service/i });
    await selectFromCommand(page, healthcareServiceTrigger, {
      search: data.healthcareService!,
      itemIndex: 0,
    });

    await selectFromLocationMultiSelect(page, locationTrigger(page), {
      search: data.location!,
    });

    const diagCombobox = page
      .getByRole("combobox")
      .filter({ hasText: /search.*diagnostic/i });
    await selectFromValueSet(page, diagCombobox, {
      search: data.diagnosticReportCode!,
    });
  }

  await closeAnyOpenPopovers(page);
  await page.getByRole("button", { name: /^create$/i }).click();

  await expectToast(page, /activity definition created successfully/i);

  await expect(page).toHaveURL(
    `/facility/${facilityId}/settings/activity_definitions`,
  );

  return data;
}

// ---------------------------------------------------------------------------
// API seeding. Specs seed the definitions they need here and drive the UI
// only for the behaviour under test.
// ---------------------------------------------------------------------------

export interface Coding {
  system: string;
  code: string;
  display: string;
}

/** The procedure code of the fixture "Lipid Panel" test (care/fixtures). */
export const FIXTURE_ACTIVITY_CODE: Coding = {
  system: "http://snomed.info/sct",
  code: "16254007",
  display: "Lipid panel",
};

/** A concept of the care body site value set (system-body-site-observation). */
export const FIXTURE_BODY_SITE: Coding = {
  system: "http://snomed.info/sct",
  code: "53075003",
  display: "Distal phalanx of hallux",
};

export type DefinitionStatus = "draft" | "active" | "retired" | "unknown";

/** A unique slug value for a seeded definition. */
export function uniqueSlugValue(prefix = "e2e"): string {
  return `${prefix}-${faker.string.alphanumeric(12).toLowerCase()}`;
}

/** Creates a resource category for activity definitions under `parent`. */
export function createActivityDefinitionCategory(
  facilityId: string,
  title: string,
  parent?: string,
): Promise<SeededDefinition> {
  return createResourceCategory(facilityId, {
    title,
    resourceType: "activity_definition",
    parent,
  });
}

export interface SeededActivityDefinition extends SeededDefinition {
  slug_config: { slug_value: string };
}

/**
 * Creates an activity definition with the fixture Lipid Panel code in the
 * supplied category. Defaults to Active and Laboratory. Requirements are
 * full slugs; locations are location ids.
 */
export function createActivityDefinitionViaApi(
  facilityId: string,
  opts: {
    title: string;
    category: string;
    status?: DefinitionStatus;
    classification?: keyof typeof Classification;
    slugValue?: string;
    chargeItemDefinitions?: string[];
    specimenRequirements?: string[];
    observationRequirements?: string[];
    locations?: string[];
    bodySite?: Coding | null;
  },
): Promise<SeededActivityDefinition> {
  return apiRequest(
    "POST",
    `/api/v1/facility/${facilityId}/activity_definition/`,
    {
      title: opts.title,
      slug_value: opts.slugValue ?? uniqueSlugValue(),
      category: opts.category,
      status: opts.status ?? "active",
      description: `Seeded ${opts.title}`,
      usage: "Seeded by the Playwright suite",
      classification: opts.classification ?? "laboratory",
      kind: "service_request",
      code: FIXTURE_ACTIVITY_CODE,
      body_site: opts.bodySite ?? null,
      derived_from_uri: null,
      diagnostic_report_codes: [],
      healthcare_service: null,
      charge_item_definitions: opts.chargeItemDefinitions ?? [],
      specimen_requirements: opts.specimenRequirements ?? [],
      observation_result_requirements: opts.observationRequirements ?? [],
      locations: opts.locations ?? [],
    },
  );
}

interface ActivityDefinitionRetrieve {
  slug: string;
  title: string;
  status: DefinitionStatus;
  slug_config: { slug_value: string };
}

/** Reads an activity definition by its full slug. */
export function getActivityDefinitionViaApi(
  facilityId: string,
  slug: string,
): Promise<ActivityDefinitionRetrieve> {
  return apiRequest(
    "GET",
    `/api/v1/facility/${facilityId}/activity_definition/${slug}/`,
  );
}

/** Lists the facility's activity definitions whose title matches `title`. */
export async function findActivityDefinitions(
  facilityId: string,
  title: string,
): Promise<{ slug: string; title: string; status: string }[]> {
  const params = new URLSearchParams({ title, limit: "50" });
  const { results } = await apiRequest<{
    results: { slug: string; title: string; status: string }[];
  }>("GET", `/api/v1/facility/${facilityId}/activity_definition/?${params}`);
  return results.filter((definition) => definition.title === title);
}

const DEFINITION_READ_ONLY_FIELDS = [
  "id",
  "slug",
  "slug_config",
  "version",
  "facility",
  "created_by",
  "updated_by",
  "created_date",
  "modified_date",
];

function withoutReadOnlyFields(definition: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(definition).filter(
      ([key]) => !DEFINITION_READ_ONLY_FIELDS.includes(key),
    ),
  );
}

/**
 * Creates a specimen definition as a copy of the fixture one with slug value
 * `from` (e.g. "urinalysis-specimen"), with a new title and status.
 */
export async function copySpecimenDefinition(
  facilityId: string,
  opts: { from: string; title: string; status?: DefinitionStatus },
): Promise<SeededDefinition> {
  const source = await apiRequest<Record<string, unknown>>(
    "GET",
    `/api/v1/facility/${facilityId}/specimen_definition/f-${facilityId}-${opts.from}/`,
  );
  return apiRequest(
    "POST",
    `/api/v1/facility/${facilityId}/specimen_definition/`,
    {
      ...withoutReadOnlyFields(source),
      title: opts.title,
      slug_value: uniqueSlugValue(),
      status: opts.status ?? "active",
    },
  );
}

/**
 * Creates an observation definition as a copy of the fixture one with slug
 * value `from` (e.g. "urinalysis-observation"), with a new title and status.
 */
export async function copyObservationDefinition(
  facilityId: string,
  opts: { from: string; title: string; status?: DefinitionStatus },
): Promise<SeededDefinition> {
  const source = await apiRequest<Record<string, unknown>>(
    "GET",
    `/api/v1/observation_definition/f-${facilityId}-${opts.from}/`,
  );
  return apiRequest("POST", `/api/v1/observation_definition/`, {
    ...withoutReadOnlyFields(source),
    facility: facilityId,
    title: opts.title,
    slug_value: uniqueSlugValue(),
    status: opts.status ?? "active",
  });
}

/** The URL of the create form in an activity definition category. */
export function newActivityDefinitionUrl(
  facilityId: string,
  categorySlug: string,
): string {
  return `/facility/${facilityId}/settings/activity_definitions/categories/${categorySlug}/new`;
}

/** The URL of an activity definition's detail page. */
export function activityDefinitionUrl(
  facilityId: string,
  slug: string,
): string {
  return `/facility/${facilityId}/settings/activity_definitions/${slug}`;
}

/**
 * Fills the required fields of the open create form (Title, Description,
 * Usage, Category, Code) and returns the values. Pass `slug` to overwrite
 * the slug generated from the title.
 */
export async function fillRequiredActivityDefinitionFields(
  page: Page,
  opts: { title?: string; slug?: string } = {},
) {
  const data = {
    ...generateActivityDefinitionData(),
    ...(opts.title ? { title: opts.title } : {}),
  };
  await page.getByLabel(/title.*\*/i).fill(data.title);
  const slug = page.getByLabel(/slug/i);
  await expect(slug).toHaveValue(expectedSlug(data.title));
  if (opts.slug) await slug.fill(opts.slug);
  await page.getByLabel(/description.*\*/i).fill(data.description);
  await page.getByLabel(/usage.*\*/i).fill(data.usage);
  await page.getByRole("combobox", { name: /^category\s*\*$/i }).click();
  await page.getByRole("option", { name: data.classification }).click();
  await selectFromValueSet(
    page,
    page.getByRole("combobox", { name: /^code/i }),
    {
      search: data.code,
    },
  );
  return { ...data, slug: opts.slug ?? expectedSlug(data.title) };
}

/**
 * Opens the encounter's Create Service Request form and its activity
 * definition picker, and returns the picker's search box.
 */
export async function openActivityDefinitionPicker(
  page: Page,
  facilityId: string,
  patientId: string,
  encounterId: string,
): Promise<Locator> {
  await page.goto(
    `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/service_requests`,
  );
  await page
    .getByRole("link", { name: "Create Service Request", exact: true })
    .click();
  const block = questionBlock(page, "Service Request");
  await block
    .getByRole("button", { name: "Select activity definition" })
    .click();
  const search = page.getByRole("combobox", {
    name: "Search activity definitions",
    exact: true,
  });
  await expect(search).toBeVisible();
  return search;
}

/**
 * Searches the open activity definition picker and waits for the results.
 * Returns the picker's tree.
 */
export async function searchActivityDefinitionPicker(
  page: Page,
  text: string,
): Promise<Locator> {
  const searched = page.waitForResponse(
    (response) =>
      response.url().includes("/activity_definition/") &&
      new URL(response.url()).searchParams.get("title") === text,
  );
  await page
    .getByRole("combobox", { name: "Search activity definitions", exact: true })
    .fill(text);
  await searched;
  return page.getByRole("tree");
}
