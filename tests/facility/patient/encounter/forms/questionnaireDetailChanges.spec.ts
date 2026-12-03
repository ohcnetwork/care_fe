import { faker } from "@faker-js/faker";
import {
  type BrowserContext,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import {
  adminApiHeaders,
  apiBaseUrl,
  createQuestionnaire,
  createQuestionnaireViaApi,
  fetchQuestionnaireViaApi,
  openQuestionBuilder,
  questionBlock,
  type QuestionDefinition,
  questionnaireHeaderBadges,
  saveQuestionnaireStatus,
  stringQuestion,
} from "tests/helper/questionnaireV2";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";
import { DEFAULT_DISPOSABLE_USER_PASSWORD, signIn } from "tests/helper/user";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

const LIST_PATH = "/admin/questionnaires";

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

/** Submits `answers` to the questionnaire on the encounter. */
async function submitResponseViaApi(
  questionnaireId: string,
  { patientId, encounterId }: { patientId: string; encounterId: string },
  answers: [question: QuestionDefinition, value: string][],
) {
  return api<{ id: string }>(
    `/api/v1/questionnaire/${questionnaireId}/submit/`,
    {
      resource_id: encounterId,
      encounter: encounterId,
      patient: patientId,
      results: answers.map(([question, value]) => ({
        question_id: question.id,
        values: [{ value }],
      })),
    },
  );
}

/** The submitted responses listed on the encounter's Updates page. */
async function openEncounterResponses(
  page: Page,
  encounterPath: string,
): Promise<Locator> {
  await page.goto(`${encounterPath}/updates`);
  return page.getByRole("region", { name: "Questionnaire Responses" });
}

/** Expects one answer row labelled `question` that reads `answer`. */
async function expectAnswerRow(
  scope: Locator,
  question: string,
  answer: string,
) {
  const row = scope
    .locator("tr, dl > div")
    .filter({ has: scope.page().getByText(question, { exact: true }) });
  await expect(row).toHaveCount(1);
  await expect(row.locator("td, dd").last()).toHaveText(answer);
}

/** Expects the response's own page to show `question` answered `answer`. */
async function expectResponsePageAnswer(
  page: Page,
  responsePath: string,
  question: string,
  answer: string,
) {
  await page.goto(responsePath);
  await expect(page.getByText(answer, { exact: true })).toBeVisible();
  await expect(page.getByText(question, { exact: true })).toBeVisible();
}

/**
 * What a change saved on the admin detail page does to the encounters that
 * fill the questionnaire: which forms are offered, to whom, and how earlier
 * responses read after the questions or the status change.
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

    try {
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
    } finally {
      for (const context of contexts) await context.close();
    }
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

  test("a response keeps the answer to a question deleted after it was filled", async ({
    page,
  }) => {
    const facilityId = getFacilityId();
    const encounter = await createQuestionnaireEncounter(facilityId);
    const stamp = faker.string.alphanumeric(8).toLowerCase();
    const kept = stringQuestion(`Kept question ${stamp}`);
    const removed = stringQuestion(`Removed question ${stamp}`);
    const keptAnswer = `Kept answer ${stamp}`;
    const removedAnswer = `Removed answer ${stamp}`;
    const questionnaire = await createQuestionnaireViaApi({
      title: `QV2 Deleted Question ${stamp}`,
      slug: `qv2-deleted-question-${stamp}`,
      status: "active",
      questions: [kept, removed],
    });
    const response = await submitResponseViaApi(questionnaire.id, encounter, [
      [kept, keptAnswer],
      [removed, removedAnswer],
    ]);
    const encounterPath = `/facility/${facilityId}/patient/${encounter.patientId}/encounter/${encounter.encounterId}`;

    await test.step("Delete the answered question in the studio (v2)", async () => {
      await page.goto(`${LIST_PATH}/${questionnaire.id}`);
      await openQuestionBuilder(page);
      const nav = page.getByRole("navigation");
      await nav.getByRole("button", { name: removed.text }).click();
      await page.getByRole("button", { name: "More options" }).click();
      await page.getByRole("menuitem", { name: "Delete question" }).click();
      await expect(
        nav.getByRole("button", { name: removed.text }),
      ).toBeHidden();
      await page.getByRole("button", { name: "Save Changes" }).click();
      await expectToast(page, "Questionnaire updated successfully");
      await page.goto(`${LIST_PATH}/${questionnaire.id}`);
      await expect(
        questionnaireHeaderBadges(page, questionnaire.title),
      ).toHaveText(["Instance", "Active", "v2"]);
      const saved = await fetchQuestionnaireViaApi(questionnaire.id);
      expect(saved.questions.map((question) => question.id)).toEqual([kept.id]);
    });

    await test.step("Encounter Updates still lists the deleted question's answer", async () => {
      const responses = await openEncounterResponses(page, encounterPath);
      await expectAnswerRow(responses, kept.text, keptAnswer);
      await expectAnswerRow(responses, removed.text, removedAnswer);
    });

    await test.step("The response page still shows the deleted question's answer", async () => {
      await expectResponsePageAnswer(
        page,
        `${encounterPath}/questionnaire_response/${response.id}`,
        removed.text,
        removedAnswer,
      );
    });

    await test.step("A new fill no longer asks the deleted question", async () => {
      await page.goto(`${encounterPath}/questionnaire/${questionnaire.id}`);
      await expect(questionBlock(page, kept.text)).toHaveCount(1);
      await expect(questionBlock(page, removed.text)).toHaveCount(0);
    });
  });

  test("a response stays readable after its questionnaire is retired", async ({
    page,
  }) => {
    const facilityId = getFacilityId();
    const encounter = await createQuestionnaireEncounter(facilityId);
    const stamp = faker.string.alphanumeric(8).toLowerCase();
    const question = stringQuestion(`Retired form question ${stamp}`);
    const answer = `Retired form answer ${stamp}`;
    const questionnaire = await createQuestionnaireViaApi({
      title: `QV2 Retired Response ${stamp}`,
      slug: `qv2-retired-response-${stamp}`,
      status: "active",
      questions: [question],
    });
    const response = await submitResponseViaApi(questionnaire.id, encounter, [
      [question, answer],
    ]);
    const encounterPath = `/facility/${facilityId}/patient/${encounter.patientId}/encounter/${encounter.encounterId}`;

    await test.step("Retire it on the detail page", async () => {
      await page.goto(`${LIST_PATH}/${questionnaire.id}`);
      await saveQuestionnaireStatus(page, "Retired");
      await expect(
        questionnaireHeaderBadges(page, questionnaire.title),
      ).toHaveText(["Instance", "Retired", "v1"]);
    });

    await test.step("Encounter Updates still lists the response", async () => {
      const responses = await openEncounterResponses(page, encounterPath);
      const card = responses
        .locator('[data-slot="card"]')
        .filter({ hasText: questionnaire.title });
      await expect(card).toHaveCount(1);
      await expectAnswerRow(card, question.text, answer);
    });

    await test.step("The response page still shows the answer", async () => {
      await expectResponsePageAnswer(
        page,
        `${encounterPath}/questionnaire_response/${response.id}`,
        question.text,
        answer,
      );
    });
  });
});
