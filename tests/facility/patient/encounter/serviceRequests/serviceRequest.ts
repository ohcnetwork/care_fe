import { faker } from "@faker-js/faker";
import { expect, type Locator, type Page } from "@playwright/test";
import { BODY_SITES, KNOWN_USERNAMES } from "tests/helper/commonConstants";
import { submitAndExpectSuccess } from "tests/helper/questionnaire";
import { questionBlock } from "tests/helper/questionnaireV2";
import { selectFromCommand, selectFromValueSet } from "tests/helper/ui";

export const ACTIVITY_DEFINITIONS = [
  "Urinalysis",
  "Lipid Panel",
  "Fasting Blood Glucose",
];

export const PRIORITIES = ["Routine", "Urgent", "ASAP", "Stat"];

export interface ServiceRequestTestData {
  activityDefinition: string;
  priority: string;
  /** The root category that holds the activity definition. */
  category: string;
  status: string;
  bodySite?: string;
  patientInstruction?: string;
  notes?: string;
  requestor?: string;
}

export type ServiceRequestOverrides = Partial<
  Pick<ServiceRequestTestData, "activityDefinition" | "priority">
>;

/**
 * The report type picker preselects the only remaining report code, so the
 * placeholder is not always shown. Locate the picker by its label instead.
 */
export function reportTypeCombobox(page: Page) {
  return page.getByRole("combobox", {
    name: "Select Diagnostic Report Type",
    exact: true,
  });
}

/**
 * The open activity definition picker's top-level category with this name,
 * once loaded. The picker lists the newest categories first, 20 at a time,
 * and loads more as it scrolls; other specs add categories to the fixture
 * facility, so it scrolls until the category is listed.
 */
export async function rootCategory(page: Page, name: string) {
  const tree = page.getByRole("tree");
  const category = tree.getByRole("treeitem", { name, exact: true });
  await scrollTreeUntilVisible(page, category);
  return category;
}

/**
 * The checkbox of a definition in an expanded category of the open activity
 * definition picker, once loaded. A category also lists its newest
 * definitions first, 20 at a time, and other specs add definitions to the
 * fixture categories, so it scrolls until the definition is listed.
 */
export async function categoryDefinition(page: Page, name: string) {
  const checkbox = page
    .getByRole("tree")
    .getByRole("checkbox", { name, exact: true });
  await scrollTreeUntilVisible(page, checkbox);
  return checkbox;
}

/** Scrolls the open picker's tree, loading more rows, until `target` shows. */
async function scrollTreeUntilVisible(page: Page, target: Locator) {
  const items = page.getByRole("tree").getByRole("treeitem");
  await expect(async () => {
    if ((await target.count()) === 0 && (await items.count()) > 0) {
      await items.last().hover();
      await page.mouse.wheel(0, 1000);
    }
    await expect(target).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 60_000 });
}

export function generateServiceRequestTestData(
  allFields: boolean = false,
): ServiceRequestTestData {
  const data: ServiceRequestTestData = {
    activityDefinition: faker.helpers.arrayElement(ACTIVITY_DEFINITIONS),
    priority: faker.helpers.arrayElement(PRIORITIES),
    category: "Lab Tests",
    status: "Active",
  };

  if (allFields) {
    return {
      ...data,
      bodySite: faker.helpers.arrayElement(BODY_SITES),
      patientInstruction: `Instruction: ${faker.lorem.sentence()}`,
      notes: `Note: ${faker.lorem.sentence()}`,
      requestor: faker.helpers.arrayElement(KNOWN_USERNAMES),
    };
  }

  return data;
}

export async function createServiceRequest(
  page: Page,
  facilityId: string,
  patientId: string,
  encounterId: string,
  allFields: boolean = false,
  overrides: ServiceRequestOverrides = {},
): Promise<ServiceRequestTestData> {
  const data = { ...generateServiceRequestTestData(allFields), ...overrides };

  await page.goto(
    `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/service_requests`,
  );

  await page
    .getByRole("link", { name: "Create Service Request", exact: true })
    .click();

  const block = questionBlock(page, "Service Request");
  await expect(block).toHaveCount(1);
  await block
    .getByRole("button", { name: "Select activity definition" })
    .click();
  const search = page.getByRole("combobox", {
    name: "Search activity definitions",
    exact: true,
  });
  await search.fill(data.activityDefinition);
  // Search covers every category and lists each match under its category.
  await page
    .getByRole("treeitem", { name: data.category, exact: true })
    .getByRole("checkbox", { name: data.activityDefinition, exact: true })
    .check();
  await page.getByRole("button", { name: /^Done\b/ }).click();
  await expect(search).toBeHidden();

  const serviceRequestCard = block
    .locator('[data-slot="collapsible"]')
    .filter({ hasText: data.activityDefinition });
  await serviceRequestCard.waitFor({ state: "visible" });

  await serviceRequestCard.locator('[data-slot="collapsible-trigger"]').click();

  await serviceRequestCard
    .getByRole("radio", { name: /routine/i })
    .waitFor({ state: "visible" });

  await serviceRequestCard.getByRole("radio", { name: data.priority }).check();

  if (allFields) {
    const bodySiteSelector = serviceRequestCard
      .locator("label")
      .filter({ hasText: /^Body Site$/ })
      .locator("..")
      .getByRole("combobox");
    await bodySiteSelector.waitFor({ state: "visible" });

    await selectFromValueSet(page, bodySiteSelector, {
      search: data.bodySite!,
    });

    await serviceRequestCard
      .getByPlaceholder(/enter patient instruction/i)
      .fill(data.patientInstruction!);

    const requestorSelector = serviceRequestCard
      .locator("label")
      .filter({ hasText: /^Requester$/ })
      .locator("..")
      .getByRole("combobox");
    await requestorSelector.waitFor({ state: "visible" });

    await selectFromCommand(page, requestorSelector, {
      search: data.requestor!,
    });

    // Capture the selected requestor's display name after selection
    const selectedRequestorName = await requestorSelector
      .locator("p")
      .textContent();
    data.requestor = selectedRequestorName?.trim() || data.requestor!;

    await serviceRequestCard.getByPlaceholder(/add note/i).fill(data.notes!);
  }

  // Service requests are authored on the v2 fill page — its primary action
  // is "Save Changes" (see fill/FillHeader.tsx).
  await submitAndExpectSuccess(page);

  return data;
}
