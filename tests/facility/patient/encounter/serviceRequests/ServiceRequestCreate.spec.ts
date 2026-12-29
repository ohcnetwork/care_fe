import { apiRequest } from "tests/helper/api";
import { setEncounterStatus } from "tests/helper/encounter";
import {
  createQuestionnaireEncounter,
  submitAndExpectSuccess,
} from "tests/helper/questionnaire";
import { questionBlock } from "tests/helper/questionnaireV2";
import {
  clickTabOrMenuItem,
  expectToast,
  selectComboboxOption,
} from "tests/helper/ui";
import { getApiHeaders, getApiUrl } from "tests/helper/utils";
import { getFacilityId } from "tests/support/facilityId";
import { expect, type Page, test } from "tests/test";
import {
  ACTIVITY_DEFINITIONS,
  categoryDefinition,
  createServiceRequest,
  reportTypeCombobox,
  rootCategory,
} from "./serviceRequest";
import { locationIdByName, requestCard } from "./specimen";

test.use({
  storageState: "tests/.auth/user.json",
  // Use Chromium's fake media stream so the in-browser camera capture works
  // headlessly and permission prompts are auto-accepted.
  permissions: ["camera"],
  launchOptions: {
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
    ],
  },
});

let facilityId: string;
let patientId: string;
let encounterId: string;

/**
 * Makes a facility observation definition a single value. Fixtures can define
 * it as a panel, whose report shows the components' fields instead of the one
 * result field a spec checks.
 */
async function removeObservationComponents(
  page: Page,
  facilityId: string,
  title: string,
) {
  const headers = getApiHeaders();
  const api = `${getApiUrl()}/api/v1/observation_definition/`;
  const list = await page.request.get(api, {
    headers,
    params: { facility: facilityId, title, limit: 10 },
  });
  expect(list.ok(), await list.text()).toBe(true);
  const { results } = (await list.json()) as {
    results: { slug: string; title: string }[];
  };
  const definition = results.find((item) => item.title === title);
  expect(definition, `The facility must define ${title}`).toBeDefined();

  const response = await page.request.get(`${api}${definition!.slug}/`, {
    headers,
  });
  expect(response.ok(), await response.text()).toBe(true);
  const saved = (await response.json()) as Record<string, unknown> & {
    component?: unknown[];
    slug_config: { slug_value: string };
  };
  if (!saved.component?.length) return;

  // Updates take the slug value instead of the read-only identifiers.
  const body: Record<string, unknown> = {
    ...saved,
    slug_value: saved.slug_config.slug_value,
    component: [],
  };
  for (const key of ["id", "slug", "slug_config", "facility", "version"]) {
    delete body[key];
  }
  const updated = await page.request.put(`${api}${definition!.slug}/`, {
    headers,
    data: body,
  });
  expect(updated.ok(), await updated.text()).toBe(true);
}

async function holdRequests(page: Page, matches: (url: URL) => boolean) {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let count = 0;
  await page.route(matches, async (route) => {
    count++;
    await gate;
    await route.continue();
  });
  return { count: () => count, release };
}

test.beforeEach(async () => {
  facilityId = getFacilityId();
  ({ patientId, encounterId } = await createQuestionnaireEncounter(facilityId));
});

test.describe("Patient Service Request Tab", () => {
  test("should create a service request with required fields", async ({
    page,
  }) => {
    const serviceRequestData = await createServiceRequest(
      page,
      facilityId,
      patientId,
      encounterId,
    );

    await expect(page).toHaveURL(
      `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/updates`,
    );

    await clickTabOrMenuItem(page, /service requests/i);
    await expect(page).toHaveURL(/\/service_requests$/);

    const firstRow = page
      .locator('[data-slot="table-body"] [data-slot="table-row"]')
      .first();

    await expect(
      firstRow.getByText(serviceRequestData.activityDefinition).first(),
    ).toBeVisible();

    await expect(firstRow.getByText("Active")).toBeVisible();

    await expect(firstRow.getByText(serviceRequestData.priority)).toBeVisible();
  });

  test("should create a service request with all fields", async ({ page }) => {
    const serviceRequestData = await createServiceRequest(
      page,
      facilityId,
      patientId,
      encounterId,
      true,
    );

    await expect(page).toHaveURL(
      `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/updates`,
    );

    await clickTabOrMenuItem(page, /service requests/i);
    await expect(page).toHaveURL(/\/service_requests$/);

    const firstRow = page
      .locator('[data-slot="table-body"] [data-slot="table-row"]')
      .first();

    await expect(
      firstRow.getByText(serviceRequestData.activityDefinition).first(),
    ).toBeVisible();

    await expect(firstRow.getByText(serviceRequestData.status)).toBeVisible();

    await expect(firstRow.getByText(serviceRequestData.priority)).toBeVisible();

    // Verify details in the detail view
    await firstRow.getByRole("button", { name: "See Details" }).click();
    await expect(page).toHaveURL(
      new RegExp(`/facility/${facilityId}/service_requests/[0-9a-f-]+$`),
    );
    const serviceRequestId = new URL(page.url()).pathname.split("/").at(-1)!;

    const card = requestCard(page, serviceRequestData.activityDefinition);
    await expect(
      card.getByRole("heading", {
        name: serviceRequestData.activityDefinition,
        level: 2,
      }),
    ).toBeVisible();
    // The form's "Stat" option shows as "STAT" on the page.
    await expect(
      card.getByText(new RegExp(`^${serviceRequestData.priority}$`, "i")),
    ).toBeVisible();
    await expect(card).toContainText(
      new RegExp(`Requested by\\s*${serviceRequestData.requestor!}`),
    );
    await expect(card).toContainText(
      `Patient Instruction: ${serviceRequestData.patientInstruction!}`,
    );
    await expect(card).toContainText(`Note: ${serviceRequestData.notes!}`);

    // The request page does not show the body site; check it was saved.
    const saved = await apiRequest<{
      body_site: { display: string } | null;
      patient_instruction: string | null;
      note: string | null;
    }>(
      "GET",
      `/api/v1/facility/${facilityId}/service_request/${serviceRequestId}/`,
    );
    expect(saved.body_site?.display.toLowerCase()).toContain(
      serviceRequestData.bodySite!.toLowerCase(),
    );
    expect(saved.patient_instruction).toBe(
      serviceRequestData.patientInstruction,
    );
    expect(saved.note).toBe(serviceRequestData.notes);
  });

  test("orders from quick actions and creates linked charge items", async ({
    page,
  }) => {
    const block = questionBlock(page, "Service Request");
    const search = page.getByRole("combobox", {
      name: "Search activity definitions",
      exact: true,
    });

    await test.step("Quick Actions opens the Service Request form", async () => {
      await page.goto(
        `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/updates`,
      );
      await page
        .getByRole("region", { name: "Quick Actions" })
        .getByRole("link", { name: /^Service Request/ })
        .click();
      await expect(page).toHaveURL(/\/questionnaire\/service_request(\?|$)/);
      await expect(block).toHaveCount(1);
    });

    await test.step("Saving with no order is refused", async () => {
      const writes: string[] = [];
      page.on("request", (request) => {
        if (request.method() === "POST") writes.push(request.url());
      });
      await page
        .getByRole("button", { name: "Save Changes", exact: true })
        .click();
      // The question is required, so the form flags it instead of saving.
      await expect(
        block.getByRole("alert").filter({ hasText: "This field is required" }),
      ).toBeVisible();
      expect(writes).toEqual([]);
    });

    await test.step("The ordered test shows its price", async () => {
      await block
        .getByRole("button", { name: "Select activity definition" })
        .click();
      await search.fill("Urinalysis");
      await page
        .getByRole("treeitem", { name: "Lab Tests", exact: true })
        .getByRole("checkbox", { name: "Urinalysis", exact: true })
        .check();
      await page.getByRole("button", { name: /^Done\b/ }).click();
      await expect(search).toBeHidden();
      const orderCard = block
        .locator('[data-slot="collapsible"]')
        .filter({ hasText: "Urinalysis" });
      // The base price of the fixture "Urinalysis Test" charge item definition.
      await expect(orderCard).toContainText("₹500.00");
      await submitAndExpectSuccess(page);
    });

    await test.step("The request has its charge item and is on the lab's list", async () => {
      await clickTabOrMenuItem(page, /service requests/i);
      await page
        .locator('[data-slot="table-body"] [data-slot="table-row"]')
        .filter({ hasText: "Urinalysis" })
        .getByRole("button", { name: "See Details" })
        .click();
      const card = requestCard(page, "Urinalysis");
      await expect(card).toBeVisible();
      await card
        .getByRole("button", { name: "1 Charge Item", exact: true })
        .click();
      await expect(card.getByText("Urinalysis Test")).toBeVisible();
      await expect(card.getByText("Billable", { exact: true })).toBeVisible();
      const serviceRequestId = new URL(page.url()).pathname.split("/").at(-1);

      const locationId = await locationIdByName(facilityId);
      await page.goto(
        `/facility/${facilityId}/locations/${locationId}/service_requests?patient=${patientId}`,
      );
      await expect(
        page.getByRole("tab", { name: "Active", exact: true }),
      ).toHaveAttribute("aria-selected", "true");
      await page
        .getByRole("row")
        .filter({ hasText: "Urinalysis" })
        .getByRole("button", { name: "See Details" })
        .click();
      await expect(page).toHaveURL(
        `/facility/${facilityId}/locations/${locationId}/service_requests/${serviceRequestId}`,
      );
    });
  });

  test("hides ordering on a closed encounter", async ({ page }) => {
    await setEncounterStatus(encounterId, "completed");
    const encounterPath = `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}`;

    await test.step("The overview has no quick actions", async () => {
      await page.goto(`${encounterPath}/updates`);
      await expect(
        page.getByRole("button", { name: "Status History: Completed" }),
      ).toBeVisible();
      // Wait for the overview's widgets before checking what it leaves out.
      await expect(page.getByRole("tab", { name: "Overview" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect(
        page.getByRole("button", { name: "Loading workspace…" }),
      ).toHaveCount(0);
      await expect(
        page.getByRole("region", { name: "Quick Actions" }),
      ).toHaveCount(0);
    });

    await test.step("The service requests tab has no create link", async () => {
      await page.goto(`${encounterPath}/service_requests`);
      await expect(
        page.getByText("No service requests found", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("link", { name: "Create Service Request" }),
      ).toHaveCount(0);
    });
  });

  test("should add several service requests from one picker", async ({
    page,
  }) => {
    const [first, second, third] = ACTIVITY_DEFINITIONS;
    const block = questionBlock(page, "Service Request");
    const search = page.getByRole("combobox", {
      name: "Search activity definitions",
      exact: true,
    });

    await test.step("Open the picker and expand a category", async () => {
      await page.goto(
        `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/service_requests`,
      );
      await page
        .getByRole("link", { name: "Create Service Request", exact: true })
        .click();
      await expect(block).toHaveCount(1);
      await block
        .getByRole("button", { name: "Select activity definition" })
        .click();
      // Categories only group definitions, so they have no checkbox.
      const labTests = await rootCategory(page, "Lab Tests");
      await expect(labTests.getByRole("checkbox")).toHaveCount(0);
      // Clicking a category's name expands it and leaves focus in the search box.
      await labTests.getByText("Lab Tests", { exact: true }).click();
      await expect(
        labTests.getByRole("button", { name: "Collapse Lab Tests" }),
      ).toHaveAttribute("aria-expanded", "true");
      await expect(search).toBeFocused();
    });

    await test.step("Tick three definitions and untick one", async () => {
      const setTicked = async (name: string, ticked: boolean) => {
        await search.fill(name);
        await page
          .getByRole("tree")
          .getByRole("checkbox", { name, exact: true })
          .setChecked(ticked);
      };
      await setTicked(first, true);
      const nextSearch = await holdRequests(
        page,
        (url) =>
          url.pathname.endsWith("/activity_definition/") &&
          url.searchParams.get("title") === second,
      );
      try {
        await search.fill(second);
        await expect.poll(nextSearch.count).toBe(1);
        await expect(
          page
            .getByRole("tree")
            .getByRole("checkbox", { name: first, exact: true }),
        ).toBeHidden();
      } finally {
        nextSearch.release();
      }
      await setTicked(second, true);
      await setTicked(third, true);
      // The panel stays open while ticking, so a definition can be unticked.
      await setTicked(second, false);
      await page.getByRole("button", { name: /^Done\b/ }).click();
      await expect(search).toBeHidden();

      const cards = block.locator('[data-slot="collapsible"]');
      await expect(cards).toHaveCount(2);
      await expect(cards.filter({ hasText: first })).toHaveCount(1);
      await expect(cards.filter({ hasText: third })).toHaveCount(1);
    });

    await test.step("Save and check the saved requests", async () => {
      await submitAndExpectSuccess(page);
      await clickTabOrMenuItem(page, /service requests/i);
      await expect(page).toHaveURL(/\/service_requests$/);
      const rows = page.locator(
        '[data-slot="table-body"] [data-slot="table-row"]',
      );
      await expect(rows.filter({ hasText: first })).toHaveCount(1);
      await expect(rows.filter({ hasText: third })).toHaveCount(1);
      await expect(rows.filter({ hasText: second })).toHaveCount(0);
    });
  });

  test("should wait for a checked definition before saving orders", async ({
    page,
  }) => {
    const [first, second] = ACTIVITY_DEFINITIONS;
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
    const tree = page.getByRole("tree");
    const labTests = await rootCategory(page, "Lab Tests");
    await labTests.getByRole("button", { name: "Expand Lab Tests" }).click();
    await (await categoryDefinition(page, first)).check();
    const cards = block.locator('[data-slot="collapsible"]');
    await expect(cards.filter({ hasText: first })).toBeVisible();

    const details = await holdRequests(page, (url) =>
      /\/activity_definition\/[^/]+\/$/.test(url.pathname),
    );
    const save = page.getByRole("button", {
      name: "Save Changes",
      exact: true,
    });
    const minimize = page.getByRole("button", {
      name: "Minimize",
      exact: true,
    });
    try {
      await (await categoryDefinition(page, second)).check();
      await expect.poll(details.count).toBe(1);
      await page.getByRole("button", { name: /^Done\b/ }).click();
      await expect(save).toBeDisabled();
      await expect(minimize).toBeDisabled();
      // The shortcut ignores keys while the picker is still open.
      await expect(tree).toBeHidden();
      await page.keyboard.press("Shift+Enter");
      // The shortcut says why it doesn't save yet.
      await expect(
        page.getByText(
          "Some answers are still loading. Save once they finish.",
          { exact: true },
        ),
      ).toBeVisible();
    } finally {
      details.release();
    }

    await expect(cards.filter({ hasText: second })).toBeVisible();
    await expect(save).toBeEnabled();
    await expect(minimize).toBeEnabled();
    await submitAndExpectSuccess(page);
    await clickTabOrMenuItem(page, /service requests/i);
    const rows = page.locator(
      '[data-slot="table-body"] [data-slot="table-row"]',
    );
    await expect(rows.filter({ hasText: first })).toHaveCount(1);
    await expect(rows.filter({ hasText: second })).toHaveCount(1);
    expect(details.count()).toBe(1);
  });

  test("should undo unticking a definition", async ({ page }) => {
    const [first, second, third] = ACTIVITY_DEFINITIONS;
    await page.goto(
      `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/service_requests`,
    );
    await page
      .getByRole("link", { name: "Create Service Request", exact: true })
      .click();
    const block = questionBlock(page, "Service Request");
    const cards = block.locator('[data-slot="collapsible"]');
    const search = page.getByRole("combobox", {
      name: "Search activity definitions",
      exact: true,
    });
    const setTicked = async (name: string, ticked: boolean) => {
      await search.fill(name);
      await page
        .getByRole("tree")
        .getByRole("checkbox", { name, exact: true })
        .setChecked(ticked);
    };

    await block
      .getByRole("button", { name: "Select activity definition" })
      .click();
    await setTicked(first, true);
    await setTicked(second, true);
    await setTicked(third, true);
    await expect(cards).toHaveCount(3);
    await setTicked(third, false);
    await setTicked(first, false);
    await page.getByRole("button", { name: /^Done\b/ }).click();
    await expect(cards).toHaveCount(1);

    // Unticking drops the card's details, so the toast offers to restore it,
    // back in its place. Only the latest untick keeps its toast; the short
    // timeout keeps the earlier toast from closing on its own first.
    const toasts = page.locator("li[data-sonner-toast]");
    const earlier = toasts.filter({ hasText: `Removed ${third}` });
    await expect(earlier).toHaveCount(0, { timeout: 2_000 });
    await toasts
      .filter({ hasText: `Removed ${first}` })
      .getByRole("button", { name: "Undo", exact: true })
      .click();
    await expect(cards).toHaveCount(2);
    await expect(cards.first()).toContainText(first);
    await expect(cards.nth(1)).toContainText(second);
  });

  test("Undo restores the same repeat row after an earlier row is removed", async ({
    page,
  }) => {
    const questionnaireId = crypto.randomUUID();
    await page.route(`**/api/v1/questionnaire/${questionnaireId}/`, (route) =>
      route.fulfill({
        json: {
          id: questionnaireId,
          version: "1",
          slug: "repeat-orders",
          title: "Repeat orders",
          status: "active",
          subject_type: "encounter",
          questions: [
            {
              id: "order-group",
              link_id: "order-group",
              text: "Orders",
              type: "group",
              repeats: true,
              questions: [
                {
                  id: "tests",
                  link_id: "tests",
                  text: "Tests",
                  type: "structured",
                  structured_type: "service_request",
                },
              ],
            },
          ],
        },
      }),
    );
    await page.goto(
      `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/questionnaire/${questionnaireId}`,
    );
    const addRow = page.getByRole("button", {
      name: "Add Another",
      exact: true,
    });
    await addRow.click();
    await addRow.click();
    await addRow.click();
    const rows = page.locator("[data-group-row]");
    const select = { name: "Select activity definition", exact: true };
    const search = page.getByRole("combobox", {
      name: "Search activity definitions",
    });
    const [first, second] = ACTIVITY_DEFINITIONS;
    for (const [index, definition] of [first, second].entries()) {
      const row = rows.nth(index + 1);
      await row.getByRole("button", select).click();
      await search.fill(definition);
      await page
        .getByRole("checkbox", { name: definition, exact: true })
        .check();
      await page.getByRole("button", { name: /^Done\b/ }).click();
      await expect(search).toBeHidden();
      await expect(row.locator('[data-slot="collapsible"]')).toContainText(
        definition,
      );
    }

    await rows.nth(1).getByRole("button", select).click();
    await page.getByRole("button", { name: "Clear all", exact: true }).click();
    await search.press("Escape");
    await page
      .getByRole("button", { name: "Remove Orders (1)", exact: true })
      .click();
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(rows).toHaveCount(2);
    await expect(
      rows.first().locator('[data-slot="collapsible"]'),
    ).toContainText(first);
    await expect(
      rows.last().locator('[data-slot="collapsible"]'),
    ).toContainText(second);
  });

  test("should retry a category whose contents failed to load", async ({
    page,
  }) => {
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

    // Fail the category's definitions once, as a dropped connection would.
    const categoryDefinitions = (url: URL) =>
      url.pathname.endsWith("/activity_definition/") &&
      url.searchParams.has("category");
    await page.route(categoryDefinitions, (route) => route.abort());
    const tree = page.getByRole("tree");
    const labTests = await rootCategory(page, "Lab Tests");
    await labTests.getByRole("button", { name: "Expand Lab Tests" }).click();
    await expect(tree.getByText("Couldn't load these options.")).toBeVisible();

    // Search results don't page by category, so the failure hides while
    // searching and comes back after.
    const search = page.getByRole("combobox", {
      name: "Search activity definitions",
      exact: true,
    });
    await search.fill(ACTIVITY_DEFINITIONS[0]);
    await expect(
      tree.getByRole("checkbox", {
        name: ACTIVITY_DEFINITIONS[0],
        exact: true,
      }),
    ).toBeVisible();
    await expect(tree.getByText("Couldn't load these options.")).toBeHidden();
    await search.fill("");
    await expect(tree.getByText("Couldn't load these options.")).toBeVisible();

    await page.unroute(categoryDefinitions);
    await tree.getByRole("button", { name: "Retry", exact: true }).click();
    await expect(
      await categoryDefinition(page, ACTIVITY_DEFINITIONS[0]),
    ).toBeVisible();
    await expect(tree.getByText("Couldn't load these options.")).toBeHidden();
  });

  test("should retry the top-level categories from the keyboard", async ({
    page,
  }) => {
    // Fail the first load of the root categories, which starts as soon as
    // the question renders.
    const rootCategories = (url: URL) =>
      url.pathname.endsWith("/resource_category/") &&
      url.searchParams.get("parent") === "";
    let retryReady = false;
    await page.route(rootCategories, (route) =>
      retryReady
        ? route.fulfill({
            json: {
              count: 1,
              results: [{ slug: "imaging", title: "Imaging" }],
            },
          })
        : route.abort(),
    );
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
    const failed = page.getByText("Couldn't load these options.");
    await expect(failed).toBeVisible();
    await expect(page.getByText("No results found")).toBeHidden();

    // A definition picked through search shows under its category, and the
    // top level's retry stays beside it while the top level is failing.
    const search = page.getByRole("combobox", {
      name: "Search activity definitions",
      exact: true,
    });
    const [definition] = ACTIVITY_DEFINITIONS;
    await search.fill(definition);
    await page
      .getByRole("tree")
      .getByRole("checkbox", { name: definition, exact: true })
      .check();
    await search.fill("");
    await expect(
      page.getByRole("treeitem", { name: "Lab Tests", exact: true }),
    ).toBeVisible();
    await expect(failed).toBeVisible();

    retryReady = true;
    const retry = page.getByRole("button", { name: "Retry", exact: true });
    await retry.focus();
    await page.keyboard.press("Enter");
    // The button goes away while retrying, so focus returns to the search box.
    await expect(search).toBeFocused();
    await expect(
      page.getByRole("treeitem", { name: "Imaging", exact: true }),
    ).toBeVisible();
    await expect(failed).toBeHidden();
  });

  test("ensure unit is autofilled for observations in service request", async ({
    page,
  }) => {
    const observationDefinitionTitle = "Urinalysis Observation";
    await removeObservationComponents(
      page,
      facilityId,
      observationDefinitionTitle,
    );
    await page.goto(`/facility/${facilityId}/settings/observation_definitions`);
    await page
      .getByRole("textbox", { name: "Search definitions" })
      .fill(observationDefinitionTitle);
    await page.getByRole("link", { name: "Edit" }).click();
    await page.getByRole("combobox", { name: "Data Type *" }).click();
    await page.getByRole("option", { name: "String" }).click();
    await page.getByRole("combobox", { name: "Unit" }).click();
    await page.getByPlaceholder("Select Unit").fill("milligram");
    // An option is named by its label; its code (mg) describes it.
    await page.getByRole("option", { name: "milligram", exact: true }).click();
    await page.getByRole("button", { name: "Save" }).click();

    const serviceRequestData = await createServiceRequest(
      page,
      facilityId,
      patientId,
      encounterId,
      false,
      { activityDefinition: "Urinalysis" },
    );

    await clickTabOrMenuItem(page, /service requests/i);
    await expect(page).toHaveURL(/\/service_requests$/);
    await page
      .locator('[data-slot="table-body"] [data-slot="table-row"]')
      .filter({ hasText: serviceRequestData.activityDefinition })
      .first()
      .getByRole("button", { name: "See Details" })
      .click();
    const specimens = page.locator("section").filter({ hasText: "To collect" });
    const quantity = specimens.getByRole("spinbutton", { name: "Quantity" });
    await quantity.fill("2");
    await expect(quantity).toHaveValue("2");
    await specimens.getByRole("button", { name: "More details" }).click();
    await specimens.getByRole("textbox", { name: "Notes" }).fill("Test Notes");
    const collectButton = specimens.getByRole("button", {
      name: "Collect",
      exact: true,
    });
    await expect(collectButton).toBeEnabled();
    const specimenResponse = page.waitForResponse(
      (resp) =>
        resp.url().includes("/create_specimen_from_definition/") &&
        resp.request().method() === "POST" &&
        resp.ok(),
    );
    const specimenCollectedToast = expectToast(page, /specimen collected/i);
    await Promise.all([
      collectButton.click(),
      specimenResponse,
      specimenCollectedToast,
    ]);
    await selectComboboxOption(reportTypeCombobox(page));
    await page.getByRole("button", { name: "Create Report" }).click();
    const observationGroup = page.getByRole("group", {
      name: observationDefinitionTitle,
      exact: true,
    });
    const result = observationGroup.getByRole("textbox", {
      name: observationDefinitionTitle,
      exact: true,
    });
    await result.scrollIntoViewIfNeeded();
    await expect(
      observationGroup.getByText("mg", { exact: true }),
    ).toBeVisible();
    await expect(result).toHaveAccessibleDescription("mg");
  });
});

test("should fill result value, capture a photo and save results", async ({
  page,
}) => {
  const serviceRequestData = await createServiceRequest(
    page,
    facilityId,
    patientId,
    encounterId,
    false,
    { activityDefinition: "Urinalysis" },
  );

  // Open the service request detail view
  await clickTabOrMenuItem(page, /service requests/i);
  await expect(page).toHaveURL(/\/service_requests$/);
  await page
    .locator('[data-slot="table-body"] [data-slot="table-row"]')
    .filter({ hasText: serviceRequestData.activityDefinition })
    .first()
    .getByRole("button", { name: "See Details" })
    .click();

  // Collect the specimen so a diagnostic report can be created
  const specimens = page.locator("section").filter({ hasText: "To collect" });
  await specimens.getByRole("spinbutton", { name: "Quantity" }).fill("2");
  await specimens.getByRole("button", { name: "More details" }).click();
  await specimens.getByRole("textbox", { name: "Notes" }).fill("Test Notes");
  const collectButton = specimens.getByRole("button", {
    name: "Collect",
    exact: true,
  });
  await expect(collectButton).toBeEnabled();
  const specimenCollectedToast = expectToast(page, /specimen collected/i);
  await Promise.all([collectButton.click(), specimenCollectedToast]);

  // Create the diagnostic report
  await selectComboboxOption(reportTypeCombobox(page));
  await page.getByRole("button", { name: "Create Report" }).click();

  // Fill the result value
  const resultInput = page.getByPlaceholder("Result value").first();
  await resultInput.scrollIntoViewIfNeeded();
  await resultInput.fill("5");
  await expect(resultInput).toHaveValue("5");

  // Take a photo using the in-browser camera
  await page.getByRole("button", { name: "Take Photo" }).click();
  const cameraSheet = page.getByRole("dialog", { name: "Camera", exact: true });
  await expect
    .poll(() =>
      cameraSheet
        .locator("video")
        .evaluate(
          (video: HTMLVideoElement) =>
            video.readyState >= video.HAVE_CURRENT_DATA,
        ),
    )
    .toBe(true);

  // Capture button (the large circular shutter)
  const captureButton = cameraSheet.locator("button", {
    has: page.locator("div.border-black"),
  });
  await expect(captureButton).toBeVisible();
  await captureButton.click();

  // Confirm the captured preview
  const confirmButton = cameraSheet.locator("button", {
    has: page.locator("svg.lucide-check"),
  });
  await expect(confirmButton).toBeVisible();
  await confirmButton.click();

  // The upload dialog opens with the captured file
  const uploadDialog = page.getByRole("dialog", { name: /upload file/i });
  await expect(uploadDialog).toBeVisible();
  await uploadDialog
    .getByPlaceholder("Enter File Name")
    .fill(`capture-${Date.now()}`);
  const uploadSuccessToast = expectToast(page, /file uploaded successfully/i);
  await Promise.all([
    uploadDialog.getByRole("button", { name: "Upload" }).click(),
    uploadSuccessToast,
  ]);

  // Save the results
  await page.getByRole("button", { name: "Save Results" }).click();
  await expect(page.getByText("Test results saved successfully")).toBeVisible();
});
