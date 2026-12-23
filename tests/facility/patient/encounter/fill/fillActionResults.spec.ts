import { faker } from "@faker-js/faker";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { createDepartment } from "tests/helper/facilitySeed";
import {
  createQuestionnaireEncounter,
  fillStringField,
  selectBooleanOption,
  submitAndExpectSuccess,
  submitForm,
} from "tests/helper/questionnaire";
import {
  createStudioQuestionnaire,
  showMessageStep,
  studioQuestion,
  type StudioAction,
} from "tests/helper/questionnaireStudio";
import { questionBlock } from "tests/helper/questionnaireV2";
import { apiRequest } from "tests/helper/roleUser";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

/**
 * What the actions of a form report when staff submit it
 * (flows/platform/action/submit-a-form-that-has-actions.mdx): each result
 * is a toast titled by its step, more than three collapse into one summary,
 * a refused step does not fail the submission, and an action that cannot run
 * saves nothing. Each test fills its own patient and encounter, so the
 * priority and tags it changes are its own.
 */

test.use({ storageState: "tests/.auth/user.json" });

interface TagRef {
  id: string;
  display: string;
}

/** Creates an active tag of the fixture facility for `resource`. */
function createFacilityTag(
  resource: "encounter" | "patient",
  display: string,
  facilityOrganization?: string,
): Promise<TagRef> {
  return apiRequest<TagRef>("/api/v1/tag_config/", {
    body: {
      display,
      description: "Fill action results fixture",
      category: "admin",
      status: "active",
      resource,
      facility: getFacilityId(),
      ...(facilityOrganization && {
        facility_organization: facilityOrganization,
      }),
    },
  });
}

/** An active encounter form with these questions and actions, made through the API. */
async function createActionForm(
  stamp: string,
  questions: ReturnType<typeof studioQuestion>[],
  actions: StudioAction[],
) {
  return createStudioQuestionnaire({
    title: `Action results ${stamp}`,
    slug: `action-results-${stamp.toLowerCase()}`,
    status: "active",
    questions,
    actions,
  });
}

const fillPath = (
  patientId: string,
  encounterId: string,
  questionnaireId: string,
) =>
  `/facility/${getFacilityId()}/patient/${patientId}/encounter/${encounterId}/questionnaire/${questionnaireId}`;

/** Toasts raised by the latest submit (`submitAndExpectSuccess` marks the earlier ones). */
const newToasts = (page: Page) =>
  page.locator(
    ".toaster.group [data-sonner-toast]:not([data-e2e-earlier-toast])",
  );

/** A toast of the latest submit with this title and this description. */
function resultToast(page: Page, title: string, message: string): Locator {
  return newToasts(page)
    .filter({ has: page.locator("[data-title]", { hasText: title }) })
    .filter({
      has: page.locator("[data-description]").getByText(message, {
        exact: true,
      }),
    });
}

/** The encounter's priority and tags and the patient's facility tags, read as the admin. */
async function readTargets(patientId: string, encounterId: string) {
  const encounter = await apiRequest<{
    priority: string;
    tags: { id: string }[];
  }>(`/api/v1/encounter/${encounterId}/`);
  const patient = await apiRequest<{ facility_tags?: { id: string }[] }>(
    `/api/v1/patient/${patientId}/?facility=${getFacilityId()}`,
  );
  return {
    priority: encounter.priority,
    encounterTags: encounter.tags.map(({ id }) => id),
    patientTags: (patient.facility_tags ?? []).map(({ id }) => id),
  };
}

/** How many responses to the form are saved on the encounter. */
async function savedResponses(
  patientId: string,
  encounterId: string,
  slug: string,
): Promise<number> {
  const { count } = await apiRequest<{ count: number }>(
    `/api/v1/patient/${patientId}/questionnaire_response/?encounter=${encounterId}&questionnaire_slug=${slug}`,
  );
  return count;
}

/** The "Patient Tags:" line of the patient's profile header. */
const patientHeaderTags = (page: Page) =>
  page.getByText("Patient Tags:", { exact: true }).locator("..");

test.describe("Action results at fill time", () => {
  test("priority and tag steps report what they did, and a second submit says they are already set", async ({
    page,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const facilityId = getFacilityId();
    const [encounterTag, patientTag] = await Promise.all([
      createFacilityTag("encounter", `Results encounter tag ${stamp}`),
      createFacilityTag("patient", `Results patient tag ${stamp}`),
    ]);
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId);
    const form = await createActionForm(
      stamp,
      [
        studioQuestion("Fever", "boolean", {
          link_id: "fever",
          required: true,
        }),
      ],
      [
        {
          condition: "q_fever == True",
          instructions: [
            {
              slug: "set_encounter_priority",
              params: { priority: "urgent" },
              context: "encounter",
            },
            {
              slug: "tag_encounter",
              params: { tag: encounterTag.id },
              context: "encounter",
            },
            {
              slug: "tag_patient",
              params: { tag: patientTag.id },
              context: "patient",
            },
          ],
        },
      ],
    );
    const url = fillPath(patientId, encounterId, form.id);

    await test.step("Each step reports its result in its own toast", async () => {
      await page.goto(url);
      await selectBooleanOption(page, "Fever", "Yes");
      await submitAndExpectSuccess(page);
      await expect(
        resultToast(
          page,
          "Set encounter priority",
          "Encounter priority set to urgent",
        ),
      ).toBeVisible();
      await expect(
        resultToast(
          page,
          "Tag the encounter",
          `Tagged with “${encounterTag.display}”`,
        ),
      ).toBeVisible();
      await expect(
        resultToast(
          page,
          "Tag the patient",
          `Tagged with “${patientTag.display}”`,
        ),
      ).toBeVisible();
    });

    await test.step("The encounter shows Urgent and its new tag", async () => {
      await expect(page).toHaveURL(new RegExp(`/encounter/${encounterId}/`));
      const encounterBar = page.getByRole("region", {
        name: "Encounter",
        exact: true,
      });
      await expect(
        encounterBar.getByText("Urgent", { exact: true }),
      ).toBeVisible();
      await expect(
        page
          .getByRole("region", { name: "Encounter Tags", exact: true })
          .getByText(encounterTag.display, { exact: true }),
      ).toBeVisible();
      expect(await readTargets(patientId, encounterId)).toEqual({
        priority: "urgent",
        encounterTags: [encounterTag.id],
        patientTags: [patientTag.id],
      });
    });

    await test.step("The patient's profile shows the patient tag", async () => {
      await page.goto(
        `/facility/${facilityId}/patient/${patientId}/demography`,
      );
      await expect(patientHeaderTags(page)).toContainText(patientTag.display);
    });

    await test.step("A second submit reports that everything is already set", async () => {
      await page.goto(url);
      await selectBooleanOption(page, "Fever", "Yes");
      await submitAndExpectSuccess(page);
      await expect(
        resultToast(
          page,
          "Set encounter priority",
          "Encounter priority is already urgent",
        ),
      ).toBeVisible();
      await expect(
        resultToast(page, "Tag the encounter", "Tag already set"),
      ).toBeVisible();
      await expect(
        resultToast(page, "Tag the patient", "Tag already set"),
      ).toBeVisible();
      await expect(
        newToasts(page).filter({ hasText: "Tagged with" }),
      ).toHaveCount(0);
      expect(await readTargets(patientId, encounterId)).toEqual({
        priority: "urgent",
        encounterTags: [encounterTag.id],
        patientTags: [patientTag.id],
      });
    });
  });

  test("more than three results collapse into one summary toast", async ({
    page,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const messages = [1, 2, 3, 4].map((n) => `Result ${n} of ${stamp}`);
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(getFacilityId());
    const noteTitle = `Note ${stamp}`;
    const form = await createActionForm(
      stamp,
      [studioQuestion(noteTitle, "string", { link_id: "note" })],
      [{ condition: "True", instructions: messages.map(showMessageStep) }],
    );

    await test.step("Fill and submit the form", async () => {
      await page.goto(fillPath(patientId, encounterId, form.id));
      await fillStringField(page, noteTitle, "four results");
      await submitAndExpectSuccess(page);
    });

    await test.step("One summary toast lists the four results", async () => {
      const summary = newToasts(page).filter({
        hasText: "4 instruction results",
      });
      await expect(summary).toHaveCount(1);
      await expect(summary.getByRole("listitem")).toHaveCount(4);
      for (const [index, message] of messages.entries()) {
        const entry = summary.getByRole("listitem").nth(index);
        await expect(entry).toContainText("Show a message");
        await expect(entry).toContainText(message);
      }
      // No result has a toast of its own.
      await expect(
        newToasts(page).filter({
          has: page.locator("[data-title]", { hasText: "Show a message" }),
        }),
      ).toHaveCount(0);
      for (const message of messages) {
        await expect(newToasts(page).filter({ hasText: message })).toHaveCount(
          1,
        );
      }
    });
  });

  test("an action that fails to run saves nothing and keeps the answers", async ({
    page,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(getFacilityId());
    const noteTitle = `Note ${stamp}`;
    // Comparing the text answer with a number raises on the server, so the
    // action fails to evaluate (the client cannot see the types).
    const form = await createActionForm(
      stamp,
      [
        studioQuestion(noteTitle, "string", {
          link_id: "note",
          required: true,
        }),
      ],
      [
        {
          condition: "q_note > 5",
          instructions: [showMessageStep(`Never shown ${stamp}`)],
        },
      ],
    );
    const url = fillPath(patientId, encounterId, form.id);

    await test.step("Submit the form; its actions fail to run", async () => {
      await page.goto(url);
      await fillStringField(page, noteTitle, `kept-${stamp}`);
      const batch = page.waitForResponse(
        (response) =>
          response.url().includes("/api/v1/batch_requests/") &&
          response.request().method() === "POST",
      );
      await submitForm(page);
      expect((await batch).status()).toBe(500);
    });

    await test.step("Nothing is saved and the answer is kept", async () => {
      await expectToast(
        page,
        "This form's actions failed to run, so nothing was saved. Ask the form's author to check its actions.",
      );
      await expect(
        page.getByText("Questionnaire submitted successfully"),
      ).toHaveCount(0);
      await expect(page.getByText(`Never shown ${stamp}`)).toHaveCount(0);
      await expect(page).toHaveURL(url);
      await expect(
        questionBlock(page, noteTitle).getByRole("textbox"),
      ).toHaveValue(`kept-${stamp}`);
      expect(await savedResponses(patientId, encounterId, form.slug)).toBe(0);
    });
  });
});

test.describe("Action results at fill time (nurse)", () => {
  test.use({ storageState: "tests/.auth/nurse.json" });

  test("a tag the submitter may not apply is refused without failing the submission", async ({
    page,
    request,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const facilityId = getFacilityId();
    // A new department: no fixture user holds a role in it, so only its
    // members (and superusers) may apply the tags it manages.
    const department = await createDepartment(request, facilityId, {
      name: `Tag owners ${stamp}`,
    });
    const tag = await createFacilityTag(
      "patient",
      `Department tag ${stamp}`,
      department.id,
    );
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId);
    const noteTitle = `Note ${stamp}`;
    // Authored by the admin, who may apply every tag.
    const form = await createActionForm(
      stamp,
      [studioQuestion(noteTitle, "string", { link_id: "note" })],
      [
        {
          condition: "True",
          instructions: [
            {
              slug: "tag_patient",
              params: { tag: tag.id },
              context: "patient",
            },
          ],
        },
      ],
    );

    await page.goto(fillPath(patientId, encounterId, form.id));
    await fillStringField(page, noteTitle, "refused tag");
    await submitAndExpectSuccess(page);
    await expect(
      resultToast(
        page,
        "Tag the patient",
        `You do not have permission to apply tag '${tag.display}'`,
      ),
    ).toBeVisible();

    await test.step("The response is saved and the patient is not tagged", async () => {
      expect(await savedResponses(patientId, encounterId, form.slug)).toBe(1);
      expect((await readTargets(patientId, encounterId)).patientTags).toEqual(
        [],
      );
      await page.goto(
        `/facility/${facilityId}/patient/${patientId}/demography`,
      );
      await expect(
        page.locator("#tags").getByRole("heading", { name: "Patient Tags" }),
      ).toBeVisible();
      await expect(page.locator("#tags")).not.toContainText(tag.display);
      await expect(patientHeaderTags(page)).toHaveCount(0);
    });
  });
});
