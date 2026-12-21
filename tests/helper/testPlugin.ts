import { type Page } from "@playwright/test";
import fs from "fs";
import path from "path";

export const testPluginRemoteEntryUrl =
  "http://localhost:4000/test-plugin/remoteEntry.js";

/** Serves a remote entry from `tests/fixtures/plugin/` as the only plugin. */
async function mockPluginRemote(page: Page, fixture: string) {
  const remoteEntry = fs.readFileSync(
    path.resolve("tests/fixtures/plugin", fixture),
    "utf-8",
  );
  await page.route("**/api/v1/plug_config/", (route) =>
    route.fulfill({
      json: {
        configs: [
          {
            slug: "care_test_plugin",
            meta: { url: testPluginRemoteEntryUrl },
          },
        ],
      },
    }),
  );
  await page.route(testPluginRemoteEntryUrl, (route) =>
    route.fulfill({
      body: remoteEntry,
      contentType: "application/javascript",
    }),
  );
}

/** Loads `tests/fixtures/plugin/remoteEntry.js` as the only plugin. */
export async function mockTestPlugin(page: Page) {
  await mockPluginRemote(page, "remoteEntry.js");
}

/**
 * Loads `tests/fixtures/plugin/registeredGroupRemoteEntry.js` as the only
 * plugin. It registers the `care_test_plugin.slot_chart` question group.
 */
export async function mockRegisteredGroupPlugin(page: Page) {
  await mockPluginRemote(page, "registeredGroupRemoteEntry.js");
}

/**
 * Loads `tests/fixtures/plugin/slotsRemoteEntry.js` as the only plugin. It
 * fills the PatientRegistrationForm, FacilityHomeActions and
 * UserProfileSections slots, and its PatientSearchActions component throws.
 */
export async function mockSlotsPlugin(page: Page) {
  await mockPluginRemote(page, "slotsRemoteEntry.js");
}

/**
 * A `care_test_plugin.slot_chart` group as the builder saves it, to create a
 * questionnaire through the API, and a stored answer with two rows: S1 with
 * a flag finding, and S2 with none.
 */
export function slotChartQuestion() {
  const ids = {
    group: crypto.randomUUID(),
    slot: crypto.randomUUID(),
    finding: crypto.randomUUID(),
  };
  const question = {
    id: ids.group,
    link_id: "chart",
    text: "Slot findings",
    type: "group",
    structured_type: "care_test_plugin.slot_chart",
    repeats: true,
    questions: [
      {
        id: ids.slot,
        link_id: "chart__slot",
        text: "Slot",
        type: "choice",
        required: true,
        answer_option: ["S1", "S2", "S3", "S4", "S5", "S6"].map((value) => ({
          value,
        })),
      },
      {
        id: ids.finding,
        link_id: "chart__type",
        text: "Finding",
        type: "choice",
        answer_option: [{ value: "flag" }, { value: "note" }],
      },
    ],
  };
  const answer = {
    question_id: ids.group,
    sub_results: [
      [
        { question_id: ids.slot, values: [{ value: "S1" }] },
        { question_id: ids.finding, values: [{ value: "flag" }] },
      ],
      [{ question_id: ids.slot, values: [{ value: "S2" }] }],
    ],
  };
  return { ids, question, answer };
}

/** A slot's toggle in the fixture plugin's slot chart input. */
export const slotChartSlot = (page: Page, slot: string) =>
  page.locator(
    `.care-test-plugin-slot-chart button[data-chart-slot="${slot}"]`,
  );

/**
 * Loads `tests/fixtures/plugin/navItemsRemoteEntry.js` as the only plugin. It
 * adds "Test App Reports" to the facility sidebar, "Test App Claims" under
 * Billing and "Test App Preferences" to the sidebar user menu, each with its
 * page, and hides the built-in "Resource" link.
 */
export async function mockNavItemsPlugin(page: Page) {
  await mockPluginRemote(page, "navItemsRemoteEntry.js");
}
