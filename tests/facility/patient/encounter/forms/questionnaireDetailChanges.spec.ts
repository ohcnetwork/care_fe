import { faker } from "@faker-js/faker";
import {
  type Browser,
  type BrowserContext,
  expect,
  type Page,
  test,
} from "@playwright/test";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import {
  adminApiHeaders,
  apiBaseUrl,
  createQuestionnaire,
  createQuestionnaireViaApi,
  openQuestionBuilder,
  questionBlock,
  questionnaireHeaderBadges,
  saveQuestionnaireStatus,
} from "tests/helper/questionnaireV2";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";
import { DEFAULT_DISPOSABLE_USER_PASSWORD } from "tests/helper/user";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

const LIST_PATH = "/admin/questionnaires";

type StorageState = Awaited<ReturnType<BrowserContext["storageState"]>>;

async function api<T>(path: string, body?: unknown): Promise<T> {
  const method = body === undefined ? "GET" : "POST";
  const response = await fetch(`${apiBaseUrl()}${path}`, {
    method,
    headers: adminApiHeaders(),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(
      `${method} ${path} failed: ${response.status} — ${await response.text()}`,
    );
  }
  return (await response.json()) as T;
}

/** The id of a seeded role usable in `context`. */
async function roleId(name: string, context: string): Promise<string> {
  const { results } = await api<{
    results: { id: string; name: string; contexts: string[] }[];
  }>(`/api/v1/role/?${new URLSearchParams({ name, limit: "100" })}`);
  const role = results.find(
    (entry) => entry.name === name && entry.contexts.includes(context),
  );
  if (!role) throw new Error(`The seeded ${name} role is required`);
  return role.id;
}

/**
 * A user who works the facility's encounters (Doctor on the facility root)
 * and belongs to `organizationId`. An instance questionnaire's readers come
 * from its organizations only, so that membership alone decides whether the
 * user is offered it.
 */
async function createOrganizationUser(
  facilityId: string,
  organizationId: string,
  label: string,
) {
  const username = `qv2-${label}-${faker.string.alphanumeric(8).toLowerCase()}`;
  const user = await api<{ id: string }>("/api/v1/users/", {
    username,
    password: DEFAULT_DISPOSABLE_USER_PASSWORD,
    first_name: "Form",
    last_name: label,
    email: `${username}@example.test`,
    phone_number: `+91${faker.helpers.fromRegExp(/[6-9][0-9]{9}/)}`,
    gender: "non_binary",
    role_orgs: [],
  });
  const roots = await api<{ results: { id: string }[] }>(
    `/api/v1/facility/${facilityId}/organizations/?org_type=root`,
  );
  if (roots.results.length !== 1) {
    throw new Error(
      `Expected one root organization, found ${roots.results.length}`,
    );
  }
  await api(
    `/api/v1/facility/${facilityId}/organizations/${roots.results[0].id}/users/`,
    { user: user.id, role: await roleId("Doctor", "FACILITY") },
  );
  await api(`/api/v1/organization/${organizationId}/users/`, {
    user: user.id,
    role: await roleId("Member", "ROLE_ORG"),
  });
  return { username, password: DEFAULT_DISPOSABLE_USER_PASSWORD };
}

/** Signs in through the login page and returns the signed-in storage state. */
async function signIn(
  browser: Browser,
  { username, password }: { username: string; password: string },
): Promise<StorageState> {
  const context = await browser.newContext({
    storageState: { cookies: [], origins: [] },
  });
  const page = await context.newPage();
  await page.goto("/login");
  await page.getByRole("textbox", { name: /username/i }).fill(username);
  await page.getByLabel(/^password$/i).fill(password);
  await page.getByRole("button", { name: /^sign in$/i }).click();
  await expect(
    page.getByRole("heading", {
      name: /^Good (Morning|Afternoon|Evening), .+/,
    }),
  ).toBeVisible();
  const state = await context.storageState();
  await context.close();
  return state;
}

/** Whether the encounter's Forms picker offers the questionnaire `title`. */
async function expectFormOffered(
  page: Page,
  encounterUrl: string,
  title: string,
  offered: boolean,
) {
  await page.goto(encounterUrl);
  await page.getByRole("button", { name: "Forms" }).click();
  // Wait for the search itself: before it lands, the picker can already
  // show "No results" for the unfiltered list.
  const searched = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return (
      url.pathname === "/api/v1/questionnaire/" &&
      url.searchParams.get("title") === title
    );
  });
  await page.locator("[cmdk-input]").fill(title);
  await searched;
  if (offered) {
    await expect(page.getByRole("option", { name: title })).toBeVisible();
  } else {
    await expect(page.getByText(/no results/i)).toBeVisible();
  }
}

/** Picks the role organization `name` in the detail page's Organizations. */
async function addOrganization(page: Page, name: string) {
  await page.getByRole("button", { name: "Search Organizations" }).click();
  await page.getByPlaceholder("Search Organizations").fill(name);
  await page.getByRole("option", { name }).click();
  await page.keyboard.press("Escape");
}

function organizationChip(page: Page, name: string) {
  return page.locator('[data-slot="badge"]', { hasText: name });
}

/**
 * What a change saved on the admin detail page does to the encounters that
 * fill the questionnaire: which forms are offered, to whom, and how earlier
 * responses read after the questions change.
 */
test.describe("Questionnaire v2 detail changes in encounters", () => {
  test("the status saved on the detail page decides whether encounter Forms offer it", async ({
    page,
  }) => {
    const facilityId = getFacilityId();
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId);
    const encounterUrl = `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/updates`;
    const title = `QV2 Status Forms ${faker.string.alphanumeric(8)}`;
    const detailUrl = await createQuestionnaire(page, {
      basePath: LIST_PATH,
      title,
      subjectType: "Encounter",
    });

    await test.step("A draft is not offered", async () => {
      await expectFormOffered(page, encounterUrl, title, false);
    });

    await test.step("Once saved as Active, it is offered", async () => {
      await page.goto(detailUrl);
      await saveQuestionnaireStatus(page, "Active");
      await expectFormOffered(page, encounterUrl, title, true);
    });

    await test.step("Once saved as Retired, it is no longer offered", async () => {
      await page.goto(detailUrl);
      await saveQuestionnaireStatus(page, "Retired");
      await expectFormOffered(page, encounterUrl, title, false);
    });
  });

  test("the organizations saved on the detail page decide which users are offered it", async ({
    page,
    browser,
  }) => {
    // Two users signed in through the login page, on top of the admin flow.
    test.slow();
    const facilityId = getFacilityId();
    const stamp = faker.string.alphanumeric(8);
    const wardName = `QV2 Ward ${stamp}`;
    const clinicName = `QV2 Clinic ${stamp}`;
    const title = `QV2 Org Forms ${stamp}`;
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId);
    const encounterUrl = `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/updates`;
    const contexts: BrowserContext[] = [];
    let wardPage = page;
    let clinicPage = page;

    await test.step("Two users, each in one role organization", async () => {
      const [ward, clinic] = await Promise.all(
        [wardName, clinicName].map((name) =>
          api<{ id: string }>("/api/v1/organization/", {
            name,
            org_type: "role",
            active: true,
            description: "Questionnaire access fixture",
          }),
        ),
      );
      const states = await Promise.all(
        [
          [ward.id, "ward"],
          [clinic.id, "clinic"],
        ].map(async ([organizationId, label]) =>
          signIn(
            browser,
            await createOrganizationUser(facilityId, organizationId, label),
          ),
        ),
      );
      for (const storageState of states) {
        contexts.push(await browser.newContext({ storageState }));
      }
      [wardPage, clinicPage] = await Promise.all(
        contexts.map((context) => context.newPage()),
      );
    });

    await test.step("Share an active encounter form with the ward", async () => {
      await createQuestionnaire(page, {
        basePath: LIST_PATH,
        title,
        status: "Active",
        subjectType: "Encounter",
      });
      await addOrganization(page, wardName);
      await page.getByRole("button", { name: "Save Questionnaire" }).click();
      await expectAndDismissToast(page, "Questionnaire updated successfully");
      await expect(organizationChip(page, wardName)).toBeVisible();
    });

    await test.step("Only the ward user is offered it", async () => {
      await expectFormOffered(wardPage, encounterUrl, title, true);
      await expectFormOffered(clinicPage, encounterUrl, title, false);
    });

    await test.step("Move it from the ward to the clinic", async () => {
      await organizationChip(page, wardName)
        .getByRole("button", { name: "Remove organization" })
        .click();
      await addOrganization(page, clinicName);
      await page.getByRole("button", { name: "Save Questionnaire" }).click();
      await expectAndDismissToast(page, "Questionnaire updated successfully");
      await expect(organizationChip(page, wardName)).toBeHidden();
      await expect(organizationChip(page, clinicName)).toBeVisible();
    });

    await test.step("Now only the clinic user is offered it", async () => {
      await expectFormOffered(wardPage, encounterUrl, title, false);
      await expectFormOffered(clinicPage, encounterUrl, title, true);
    });

    for (const context of contexts) await context.close();
  });

  test("a response keeps the question wording of the version it was filled on", async ({
    page,
  }) => {
    const facilityId = getFacilityId();
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId);
    const stamp = faker.string.alphanumeric(8).toLowerCase();
    const original = `Original wording ${stamp}`;
    const revised = `Revised wording ${stamp}`;
    const answer = `Answer ${stamp}`;
    const questionId = crypto.randomUUID();
    const questionnaire = await createQuestionnaireViaApi({
      title: `QV2 Revision Response ${stamp}`,
      slug: `qv2-revision-response-${stamp}`,
      status: "active",
      questions: [
        { id: questionId, link_id: "note", text: original, type: "string" },
      ],
    });
    const response = await api<{ id: string }>(
      `/api/v1/questionnaire/${questionnaire.id}/submit/`,
      {
        resource_id: encounterId,
        encounter: encounterId,
        patient: patientId,
        results: [{ question_id: questionId, values: [{ value: answer }] }],
      },
    );
    const encounterPath = `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}`;

    await test.step("Reword the question in the studio (v2)", async () => {
      await page.goto(`${LIST_PATH}/${questionnaire.id}`);
      await openQuestionBuilder(page);
      await page.getByRole("textbox", { name: "Question Title" }).fill(revised);
      await page.getByRole("button", { name: "Save Changes" }).click();
      await expectToast(page, "Questionnaire updated successfully");
      await page.goto(`${LIST_PATH}/${questionnaire.id}`);
      await expect(
        questionnaireHeaderBadges(page, questionnaire.title),
      ).toHaveText(["Instance", "Active", "v2"]);
    });

    await test.step("The earlier response still reads with the original wording", async () => {
      await page.goto(`${encounterPath}/questionnaire_response/${response.id}`);
      await expect(page.getByText(answer)).toBeVisible();
      await expect(page.getByText(original)).toBeVisible();
      await expect(page.getByText(revised)).toHaveCount(0);
    });

    await test.step("A new fill asks the revised question", async () => {
      await page.goto(`${encounterPath}/questionnaire/${questionnaire.id}`);
      await expect(questionBlock(page, revised)).toHaveCount(1);
      await expect(questionBlock(page, original)).toHaveCount(0);
    });
  });
});
