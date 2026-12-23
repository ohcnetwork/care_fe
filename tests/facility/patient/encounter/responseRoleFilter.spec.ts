import { faker } from "@faker-js/faker";
import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { adminApiHeaders, apiBaseUrl } from "tests/helper/questionnaireV2";
import { apiLogin, createRoleUser, roleIdByName } from "tests/helper/roleUser";
import { getFacilityId } from "tests/support/facilityId";

test.use({
  storageState: "tests/.auth/user.json",
  viewport: { width: 1440, height: 1000 },
});

async function api<T>(
  request: APIRequestContext,
  path: string,
  data?: unknown,
  headers = adminApiHeaders(),
): Promise<T> {
  const response = await request.fetch(`${apiBaseUrl()}${path}`, {
    method: data === undefined ? "GET" : "POST",
    headers,
    data,
  });
  expect(response.ok(), `${path}: ${await response.text()}`).toBeTruthy();
  return response.json() as Promise<T>;
}

const responseFilters = (page: Page) =>
  page.getByRole("group", { name: "Filters", exact: true });

async function selectAuthorRole(page: Page, name: string) {
  const addFilter = responseFilters(page).getByRole("button", {
    name: "Add Filter",
    exact: true,
  });
  await addFilter.click();
  // An applied field's option also shows its count of values.
  await page
    .getByRole("dialog", { name: "Add Filter", exact: true })
    .getByRole("option", { name: /^Author role/ })
    .click();
  await page
    .getByRole("searchbox", { name: "Search organization", exact: true })
    .fill(name);
  await page.getByRole("menuitemradio", { name, exact: true }).click();
  // The menu gives focus back to Add Filter once it has closed, and that
  // scrolls the page back up to the filters: a scroll made before then is
  // undone before the list can load its next page.
  await expect(addFilter).toBeFocused();
}

/** Opens the Active filters list and returns the applied author role's row. */
async function appliedAuthorRole(page: Page) {
  await responseFilters(page)
    .getByRole("button", { name: /^Filters/ })
    .click();
  return page.getByRole("group", { name: "Author role", exact: true });
}

test("author roles filter real responses across forms, pages, history, and configured widgets", async ({
  page,
  request,
}) => {
  const facilityId = getFacilityId();
  const { patientId, encounterId } =
    await createQuestionnaireEncounter(facilityId);
  const stamp = faker.string.alphanumeric(8);
  // Looked up by name: other tests add roles, and the list is newest first.
  const securityRoleId = await roleIdByName("Nurse");
  // Authors of its own, so the role organizations below change no shared
  // user's memberships.
  const physician = await createRoleUser({ role: "Doctor" });
  const nurse = await createRoleUser({ role: "Nurse" });
  const physicianHeaders = (await apiLogin(physician)).headers;
  const nurseHeaders = (await apiLogin(nurse)).headers;
  const roleOrganizations = [];
  for (const [index, author] of [physician, nurse].entries()) {
    const organization = await api<{ id: string; name: string }>(
      request,
      "/api/v1/organization/",
      {
        name: `Response authors ${index} ${stamp}`,
        org_type: "role",
        active: true,
        description: "Response filter fixture",
      },
    );
    await api(request, `/api/v1/organization/${organization.id}/users/`, {
      user: author.id,
      role: securityRoleId,
    });
    roleOrganizations.push(organization);
  }
  const [physicianRole, nurseRole] = roleOrganizations;
  const questionId = faker.string.uuid();
  const makeQuestionnaire = (slug: string, title: string) =>
    api<{ id: string; slug: string; title: string }>(
      request,
      "/api/v1/questionnaire/",
      {
        auth_context: "instance",
        subject_type: "encounter",
        status: "active",
        version: "1.0",
        slug,
        title,
        description: "Role filter fixture",
        actions: [],
        styling_metadata: {},
        questions: [
          {
            id: questionId,
            link_id: "note",
            text: "Clinical note",
            type: "string",
          },
        ],
      },
    );
  const form = await makeQuestionnaire(`role-${stamp}`, `Role review ${stamp}`);
  const otherForm = await makeQuestionnaire(
    `other-${stamp}`,
    `Other review ${stamp}`,
  );
  const submit = (
    questionnaireId: string,
    value: string,
    headers = adminApiHeaders(),
  ) =>
    api<{ id: string }>(
      request,
      `/api/v1/questionnaire/${questionnaireId}/submit/`,
      {
        patient: patientId,
        encounter: encounterId,
        resource_id: encounterId,
        results: [{ question_id: questionId, values: [{ value }] }],
      },
      headers,
    );
  const physicianNotes = Array.from(
    { length: 11 },
    (_, index) => `Physician note ${index} ${stamp}`,
  );
  for (const note of physicianNotes) {
    await submit(form.id, note, physicianHeaders);
  }
  const nurseNote = `Nursing note ${stamp}`;
  const nurseResponse = await submit(form.id, nurseNote, nurseHeaders);
  const otherNote = `Other form note ${stamp}`;
  await submit(otherForm.id, otherNote, physicianHeaders);
  const basePath = `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}`;
  const formParams = new URLSearchParams({
    questionnaire: form.id,
    questionnaireTitle: form.title,
  });

  await test.step("Role selection intersects the form filter and resets the selected response", async () => {
    await page.goto(
      `${basePath}/responses?${formParams}&responseId=${nurseResponse.id}#response-${nurseResponse.id}`,
    );
    await expect(page.getByText(nurseNote, { exact: true })).toBeVisible();
    await selectAuthorRole(page, physicianRole.name);
    await expect(page).toHaveURL(new RegExp(`role=${physicianRole.id}`));
    await expect
      .poll(() => new URL(page.url()).searchParams.get("responseId"))
      .toBeNull();
    expect(new URL(page.url()).hash).toBe("");
    expect(new URL(page.url()).searchParams.get("questionnaire")).toBe(form.id);
    await expect(
      page.getByText(physicianNotes[10], { exact: true }),
    ).toBeVisible();
    await expect(page.getByText(nurseNote, { exact: true })).toHaveCount(0);
    await expect(page.getByText(otherNote, { exact: true })).toHaveCount(0);
    await page
      .getByText(physicianNotes[1], { exact: true })
      .scrollIntoViewIfNeeded();
    await expect(
      page.getByText(physicianNotes[0], { exact: true }),
    ).toBeVisible();
  });

  await test.step("Changing and clearing the role replace cached pages without losing the form", async () => {
    await selectAuthorRole(page, nurseRole.name);
    await expect(page.getByText(nurseNote, { exact: true })).toBeVisible();
    await expect(
      page.getByText(physicianNotes[0], { exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByText(physicianNotes[10], { exact: true }),
    ).toHaveCount(0);
    await page.reload();
    await expect(page.getByText(nurseNote, { exact: true })).toBeVisible();
    const appliedRole = await appliedAuthorRole(page);
    await expect(appliedRole).toContainText(nurseRole.name);
    await appliedRole
      .getByRole("button", { name: "Remove filter", exact: true })
      .click();
    await expect
      .poll(() => new URL(page.url()).searchParams.get("role"))
      .toBeNull();
    await expect(
      page.getByText(physicianNotes[10], { exact: true }),
    ).toBeVisible();
    await expect(page.getByText(nurseNote, { exact: true })).toBeVisible();
    await expect(page.getByText(otherNote, { exact: true })).toHaveCount(0);
  });

  await test.step("Patient history uses the same persisted role filter", async () => {
    await page.goto(
      `/facility/${facilityId}/patient/${patientId}/history/responses?${formParams}&role=${nurseRole.id}`,
    );
    await expect(page.getByText(nurseNote, { exact: true })).toBeVisible();
    await expect(
      page.getByText(physicianNotes[10], { exact: true }),
    ).toHaveCount(0);
    await expect(await appliedAuthorRole(page)).toContainText(nurseRole.name);
  });

  await test.step("Links saved before forms were filtered by id still filter by slug", async () => {
    const legacyFormParams = new URLSearchParams({
      questionnaireSlug: form.slug,
      questionnaireTitle: form.title,
    });
    await page.goto(
      `/facility/${facilityId}/patient/${patientId}/history/responses?${legacyFormParams}`,
    );
    await expect(
      page.getByText(physicianNotes[10], { exact: true }),
    ).toBeVisible();
    // The other form's note is the newest, so only the slug hides it.
    await expect(page.getByText(otherNote, { exact: true })).toHaveCount(0);
  });

  await test.step("Two configured widgets independently filter the real response API", async () => {
    // Supply a workspace layout without changing the user's saved default.
    // Clinical responses and role membership are served by the real backend.
    const workspace = {
      id: faker.string.uuid(),
      name: `Role widgets ${stamp}`,
      status: "active",
      description: "Role-filtered notes",
      created_by: null,
      updated_by: null,
      template: {
        schema_version: 1,
        pages: [
          {
            key: "role-notes",
            kind: "custom",
            title: "Role notes",
            columns: [
              {
                span: 1,
                widgets: roleOrganizations.map((role) => ({
                  type: "questionnaire_responses",
                  title: role.name,
                  config: {
                    role: role.id,
                    questionnaire_slug: form.slug,
                    limit: 1,
                  },
                })),
              },
            ],
          },
        ],
      },
    };
    await page.route("**/api/v1/workspace/**", async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === "/api/v1/workspace/get_user_default_attributes/") {
        await route.fulfill({
          json: {
            count: 1,
            results: [
              { attribute: "encounter_class", value: "amb", workspace },
            ],
          },
        });
      } else if (url.pathname === "/api/v1/workspace/") {
        await route.fulfill({ json: { count: 1, results: [workspace] } });
      } else await route.continue();
    });
    await page.goto(`${basePath}/role-notes`);
    const physicianWidget = page.getByRole("region", {
      name: physicianRole.name,
      exact: true,
    });
    const nursingWidget = page.getByRole("region", {
      name: nurseRole.name,
      exact: true,
    });
    await expect(
      physicianWidget.getByText(physicianNotes[10], { exact: true }),
    ).toBeVisible();
    await expect(
      physicianWidget.getByText(nurseNote, { exact: true }),
    ).toHaveCount(0);
    await expect(
      nursingWidget.getByText(nurseNote, { exact: true }),
    ).toBeVisible();
    await expect(
      nursingWidget.getByText(physicianNotes[10], { exact: true }),
    ).toHaveCount(0);
  });
});
