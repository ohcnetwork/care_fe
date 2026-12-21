import { faker } from "@faker-js/faker";
import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  archiveTagConfig,
  createPatientTagConfig,
  type PatientTagConfig,
} from "tests/helper/patientSeed";
import {
  createQuestionnaireEncounter,
  selectBooleanOption,
} from "tests/helper/questionnaire";
import {
  fetchStudioQuestionnaire,
  openQuestionnaireStudio,
  openStudioActions,
  pickActionInstruction,
  saveStudioChanges,
  studioActionCard,
  studioQuestion,
  type StudioQuestionnaire,
} from "tests/helper/questionnaireStudio";
import { apiRequest } from "tests/helper/roleUser";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

/**
 * An action authored in the studio of an active patient questionnaire runs
 * when the form is filled from a patient's Updates tab: "when <Yes/No
 * question> is Yes", show a message and tag the patient. A "No" answer runs
 * nothing. The form and the instance tag are this test's own; the form is
 * retired and the tag archived afterwards, so neither is offered to other
 * specs.
 */

const QUESTION = "Needs a home visit";

/** Creates an active instance patient questionnaire with one Yes/No question. */
async function createPatientForm(stamp: string): Promise<StudioQuestionnaire> {
  return apiRequest<StudioQuestionnaire>("/api/v1/questionnaire/", {
    body: {
      title: `Home visit screen ${stamp}`,
      slug: `home-visit-screen-${stamp.toLowerCase()}`,
      description: "",
      version: "1.0",
      status: "active",
      subject_type: "patient",
      auth_context: "instance",
      organizations: [],
      questions: [
        studioQuestion(QUESTION, "boolean", {
          link_id: "home_visit",
          required: true,
        }),
      ],
      actions: [],
    },
  });
}

/** Retires the questionnaire, so no picker offers it any more. */
async function retire(questionnaireId: string) {
  const questionnaire = await apiRequest<{ version: unknown }>(
    `/api/v1/questionnaire/${questionnaireId}/`,
  );
  await apiRequest(`/api/v1/questionnaire/${questionnaireId}/`, {
    method: "PUT",
    body: {
      ...questionnaire,
      version: String(questionnaire.version),
      status: "retired",
    },
  });
}

/** Toasts raised since the last {@link markToasts}. */
const newToasts = (page: Page) =>
  page.locator(
    ".toaster.group [data-sonner-toast]:not([data-e2e-earlier-toast])",
  );

/** Marks the toasts on screen, so {@link newToasts} skips them. */
async function markToasts(page: Page) {
  await page
    .locator(".toaster.group [data-sonner-toast]")
    .evaluateAll((elements) =>
      elements.forEach((element) =>
        element.setAttribute("data-e2e-earlier-toast", ""),
      ),
    );
}

/** A new toast titled by a step, with this description. */
function resultToast(page: Page, title: string, message: string): Locator {
  return newToasts(page)
    .filter({ has: page.locator("[data-title]", { hasText: title }) })
    .filter({
      has: page.locator("[data-description]").getByText(message, {
        exact: true,
      }),
    });
}

/** Picks `option` in the select named `name` inside action 1. */
async function chooseInAction(page: Page, name: string, option: string) {
  await studioActionCard(page, 1)
    .getByRole("combobox", { name, exact: true })
    .click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

/** Adds a step to action 1 and picks what it does. */
async function addStep(page: Page, name: string) {
  const card = studioActionCard(page, 1);
  const pickers = card.getByRole("combobox", { name: "Instruction" });
  const count = await pickers.count();
  await card.getByRole("button", { name: "Add instruction" }).click();
  await pickActionInstruction(pickers.nth(count), name);
}

/** The patient's deployment-wide tags, read as the admin. */
async function instanceTagIds(patientId: string): Promise<string[]> {
  const patient = await apiRequest<{ instance_tags: { id: string }[] }>(
    `/api/v1/patient/${patientId}/`,
  );
  return patient.instance_tags.map(({ id }) => id);
}

/** Updates > Add Patient Updates > the form; fills the question and saves. */
async function fillFromUpdates(
  page: Page,
  patientId: string,
  form: StudioQuestionnaire,
  answer: "Yes" | "No",
) {
  await page.goto(`/facility/${getFacilityId()}/patient/${patientId}/updates`);
  await page.getByRole("link", { name: "Add Patient Updates" }).click();
  const picker = page.getByRole("combobox", {
    name: "Select a questionnaire to fill",
  });
  await picker.click();
  const dialog = page.getByRole("dialog", { name: "Forms", exact: true });
  await dialog.getByRole("combobox", { name: "Search Forms" }).fill(form.title);
  await dialog.getByRole("option", { name: form.title }).click();
  await expect(
    page.getByRole("heading", { name: form.title, level: 2 }),
  ).toBeVisible();
  await selectBooleanOption(page, QUESTION, answer);
  await markToasts(page);
  await page.getByRole("button", { name: "Save Changes", exact: true }).click();
  await expectToast(page, "Questionnaire submitted successfully");
  await expect(page).toHaveURL(new RegExp(`/patient/${patientId}/updates$`));
}

/** The "Patient Tags:" line of the patient's profile header. */
const patientHeaderTags = (page: Page) =>
  page.getByText("Patient Tags:", { exact: true }).locator("..");

test("a patient form's action shows a message and tags the patient only when its question is Yes", async ({
  page,
}) => {
  const stamp = faker.string.alphanumeric(8);
  const message = `Book a home visit ${stamp}`;
  const { patientId } = await createQuestionnaireEncounter(getFacilityId());
  let tag: PatientTagConfig | undefined;
  let form: StudioQuestionnaire | undefined;
  try {
    tag = await createPatientTagConfig({ display: `Home visit ${stamp}` });
    form = await createPatientForm(stamp);
    const tagDisplay = tag.display;

    await test.step(`Studio: when ${QUESTION} is Yes, show a message and tag the patient`, async () => {
      await openQuestionnaireStudio(page, form!.id);
      await openStudioActions(page);
      await page.getByRole("button", { name: "Add action" }).click();
      const card = studioActionCard(page, 1);
      await card.getByRole("button", { name: "Add a condition" }).click();
      await expect(
        card.getByRole("combobox", { name: "Condition 1 Field" }),
      ).toHaveText(QUESTION);
      await addStep(page, "Show a message");
      await card.getByRole("textbox", { name: "Message" }).fill(message);
      await addStep(page, "Tag the patient");
      await chooseInAction(page, "Tag", tagDisplay);
      await saveStudioChanges(page);
      const { status, actions } = await fetchStudioQuestionnaire(form!.id);
      expect(status).toBe("active");
      expect(actions).toEqual([
        {
          condition: "q_home_visit == True",
          instructions: [
            { slug: "show_message", params: { message }, context: "self" },
            {
              slug: "tag_patient",
              params: { tag: tag!.id },
              context: expect.any(String),
            },
          ],
        },
      ]);
    });

    await test.step("Submitted with No: nothing happens", async () => {
      await fillFromUpdates(page, patientId, form!, "No");
      await expect(newToasts(page).filter({ hasText: message })).toHaveCount(0);
      await expect(newToasts(page).filter({ hasText: tagDisplay })).toHaveCount(
        0,
      );
      expect(await instanceTagIds(patientId)).toEqual([]);
    });

    await test.step("Submitted with Yes: the message shows and the patient is tagged", async () => {
      await fillFromUpdates(page, patientId, form!, "Yes");
      await expect(resultToast(page, "Show a message", message)).toBeVisible();
      await expect(
        resultToast(page, "Tag the patient", `Tagged with “${tagDisplay}”`),
      ).toBeVisible();
      expect(await instanceTagIds(patientId)).toEqual([tag!.id]);
    });

    await test.step("The patient's profile shows the tag", async () => {
      await page.goto(
        `/facility/${getFacilityId()}/patient/${patientId}/demography`,
      );
      await expect(patientHeaderTags(page)).toContainText(tagDisplay);
    });
  } finally {
    try {
      if (form) await retire(form.id);
    } finally {
      if (tag) await archiveTagConfig(tag);
    }
  }
});
