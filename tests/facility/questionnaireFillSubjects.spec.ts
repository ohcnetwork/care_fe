import { faker } from "@faker-js/faker";
import {
  type APIRequestContext,
  expect,
  type Locator,
  type Page,
  type Request,
  test,
} from "@playwright/test";
import { createDevice } from "tests/helper/facilitySeed";
import {
  draftFormNoteText,
  fillDraftCount,
  settleAutosaveDebounce,
} from "tests/helper/fillDrafts";
import { createLocation } from "tests/helper/locations";
import { createTestPatient } from "tests/helper/patient";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { listResponses } from "tests/helper/questionnaireResponses";
import {
  createFacilityQuestionnaireViaApi,
  createQuestionnaireViaApi,
  questionBlock,
  stringQuestion,
} from "tests/helper/questionnaireV2";
import { apiRequest } from "tests/helper/roleUser";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

/**
 * Using a form on each of the five subjects a form can be filled for
 * (`FillSubject`): encounter, patient, location, device and facility. Each
 * subject runs the same checks: the saves Care refuses (nothing answered, a
 * required question left blank), a save that lands and shows its answers,
 * every way out of the fill page (Cancel, Close, Minimize, the browser Back
 * button), and draft and retired forms, which the pickers leave out and the
 * server refuses when their fill page is opened directly.
 */

test.use({ storageState: "tests/.auth/user.json" });

type SubjectType = "encounter" | "patient" | "location" | "device" | "facility";
type FormStatus = "active" | "draft" | "retired";

interface SubjectForm {
  id: string;
  title: string;
  observationId: string;
  remarksId: string;
}

interface SavedResponse {
  id: string;
  status: string;
  responses: { question_id: string; values?: { value?: string | null }[] }[];
}

interface Subject {
  /** Where Close, Cancel, Minimize and a saved form land. */
  exitPath: string;
  fillPath: (questionnaireId: string) => string;
  /** Opens the subject's forms picker and returns its search box. */
  openPicker: (page: Page) => Promise<Locator>;
  listResponses: (questionnaireId: string) => Promise<SavedResponse[]>;
  /** Shows the saved answer where users read this subject's responses.
   *  Location, device and facility responses open in a viewer, returned so
   *  the response can be corrected from it. */
  expectResponseShown: (
    page: Page,
    form: SubjectForm,
    answer: string,
  ) => Promise<Locator | void>;
}

interface SubjectCase {
  type: SubjectType;
  create: (request: APIRequestContext) => Promise<Subject>;
}

const formsDialogSearch = (page: Page) =>
  page
    .getByRole("dialog", { name: "Forms", exact: true })
    .getByPlaceholder("Search Forms");

async function resourceResponses(
  subjectType: SubjectType,
  subjectId: string,
  questionnaireId: string,
): Promise<SavedResponse[]> {
  const search = new URLSearchParams({
    subject_type: subjectType,
    subject_id: subjectId,
    questionnaire: questionnaireId,
    limit: "100",
  });
  return (
    await apiRequest<{ results: SavedResponse[] }>(
      `/api/v1/resource_responses/?${search}`,
    )
  ).results;
}

/** Opens the saved response from the resource's Responses table. */
async function openResourceResponse(
  page: Page,
  exitPath: string,
  form: SubjectForm,
  answer: string,
): Promise<Locator> {
  await page.goto(exitPath);
  await page
    .getByRole("row")
    .filter({ hasText: form.title })
    .getByRole("button", { name: "View", exact: true })
    .click();
  const viewer = page.getByRole("dialog", { name: form.title, exact: true });
  await expect(viewer.getByText(answer, { exact: true })).toBeVisible();
  await expect(viewer.getByText("Completed", { exact: true })).toBeVisible();
  return viewer;
}

const SUBJECTS: SubjectCase[] = [
  {
    type: "encounter",
    create: async () => {
      const { patientId, encounterId } =
        await createQuestionnaireEncounter(getFacilityId());
      const base = `/facility/${getFacilityId()}/patient/${patientId}/encounter/${encounterId}`;
      return {
        exitPath: `${base}/updates`,
        fillPath: (id) => `${base}/questionnaire/${id}`,
        openPicker: async (page) => {
          await page.goto(`${base}/updates`);
          await page
            .getByRole("region", { name: "Quick Actions" })
            .getByRole("button", { name: "Forms", exact: true })
            .click();
          return formsDialogSearch(page);
        },
        listResponses: (id) => listResponses(patientId, { questionnaire: id }),
        expectResponseShown: async (page, form, answer) => {
          await page.goto(`${base}/responses`);
          await expect(
            page.locator('[id^="response-"]').filter({ hasText: form.title }),
          ).toContainText(answer);
        },
      };
    },
  },
  {
    type: "patient",
    create: async () => {
      const patientId = await createTestPatient("Fill Subject");
      const base = `/facility/${getFacilityId()}/patient/${patientId}`;
      return {
        exitPath: `${base}/updates`,
        fillPath: (id) => `${base}/questionnaire/${id}`,
        openPicker: async (page) => {
          await page.goto(`${base}/updates`);
          await page
            .getByRole("link", { name: "Add Patient Updates", exact: true })
            .click();
          await page
            .getByRole("combobox", {
              name: "Select a questionnaire to fill",
              exact: true,
            })
            .click();
          return page.getByPlaceholder("Search Forms");
        },
        listResponses: (id) => listResponses(patientId, { questionnaire: id }),
        expectResponseShown: async (page, form, answer) => {
          await page.goto(`${base}/updates`);
          await expect(
            page.locator('[data-slot="card"]').filter({ hasText: form.title }),
          ).toContainText(answer);
        },
      };
    },
  },
  {
    type: "location",
    create: async (request) => {
      const location = await createLocation(request, getFacilityId(), {
        name: `Fill subject ${faker.string.alphanumeric(8)}`,
      });
      const base = `/facility/${getFacilityId()}/locations/${location.id}`;
      return {
        exitPath: `${base}/responses`,
        fillPath: (id) => `${base}/questionnaire/${id}`,
        openPicker: async (page) => {
          await page.goto(`${base}/overview`);
          await page
            .locator('[data-cy="location-overview-page"]')
            .getByRole("button", { name: /Submit forms/ })
            .click();
          return formsDialogSearch(page);
        },
        listResponses: (id) => resourceResponses("location", location.id, id),
        expectResponseShown: (page, form, answer) =>
          openResourceResponse(page, `${base}/responses`, form, answer),
      };
    },
  },
  {
    type: "device",
    create: async (request) => {
      const device = await createDevice(request, getFacilityId(), {
        registeredName: `Fill subject ${faker.string.alphanumeric(8)}`,
      });
      const base = `/facility/${getFacilityId()}/settings/devices/${device.id}`;
      return {
        exitPath: `${base}/responses`,
        fillPath: (id) => `${base}/questionnaire/${id}`,
        openPicker: async (page) => {
          await page.goto(base);
          await page
            .getByRole("button", { name: "Submit forms", exact: true })
            .click();
          return formsDialogSearch(page);
        },
        listResponses: (id) => resourceResponses("device", device.id, id),
        expectResponseShown: (page, form, answer) =>
          openResourceResponse(page, `${base}/responses`, form, answer),
      };
    },
  },
  {
    type: "facility",
    create: async () => {
      const facilityId = getFacilityId();
      const base = `/facility/${facilityId}/settings`;
      return {
        exitPath: `${base}/responses`,
        fillPath: (id) => `${base}/questionnaire/${id}`,
        openPicker: async (page) => {
          await page.goto(`${base}/general`);
          await page
            .locator('[data-cy="facility-forms"]')
            .getByRole("button", { name: /^Submit forms/ })
            .click();
          return formsDialogSearch(page);
        },
        listResponses: (id) => resourceResponses("facility", facilityId, id),
        expectResponseShown: (page, form, answer) =>
          openResourceResponse(page, `${base}/responses`, form, answer),
      };
    },
  },
];

/** A form for the subject with an "Observation" (required unless asked
 *  otherwise) and an optional "Remarks". */
async function createForm(
  type: SubjectType,
  status: FormStatus,
  { required = true }: { required?: boolean } = {},
): Promise<SubjectForm> {
  const suffix = faker.string.alphanumeric(10).toLowerCase();
  const observation = { ...stringQuestion("Observation"), required };
  const remarks = stringQuestion("Remarks");
  const definition = {
    title: `Fill ${type} ${status} ${suffix}`,
    slug: `fill-${suffix}`,
    status,
    questions: [observation, remarks],
  };
  // Patient forms exist only at the instance level.
  const { id } =
    type === "patient"
      ? await createQuestionnaireViaApi({
          ...definition,
          subjectType: "patient",
        })
      : await createFacilityQuestionnaireViaApi({
          ...definition,
          facilityId: getFacilityId(),
          subjectType: type,
        });
  return {
    id,
    title: definition.title,
    observationId: observation.id,
    remarksId: remarks.id,
  };
}

/** Records the form submissions the page sends. */
function trackSubmissions(page: Page): Request[] {
  const submissions: Request[] = [];
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      new URL(request.url()).pathname === "/api/v1/batch_requests/"
    ) {
      submissions.push(request);
    }
  });
  return submissions;
}

/** Types a title in a forms picker and waits for the server's results. */
async function searchForms(page: Page, search: Locator, title: string) {
  const results = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return (
      url.pathname === "/api/v1/questionnaire/" &&
      url.searchParams.get("title") === title
    );
  });
  await search.fill(title);
  await results;
}

/**
 * Opens the form from the subject's Forms picker, as a user does, and
 * returns the URL it was picked on. The fill page then sits on top of that
 * page in the app's history, so Back is an in-app navigation.
 */
async function openFromPicker(
  page: Page,
  subject: Subject,
  form: SubjectForm,
): Promise<string> {
  const search = await subject.openPicker(page);
  await searchForms(page, search, form.title);
  const pickerUrl = page.url();
  // Not exact: an encounter's option also names its favourite button.
  await page.getByRole("option", { name: form.title }).click();
  await page.waitForURL((url) => url.pathname === subject.fillPath(form.id));
  await expect(questionBlock(page, "Observation")).toBeVisible();
  return pickerUrl;
}

const answersOf = (response: SavedResponse) =>
  Object.fromEntries(
    response.responses.map((answer) => [
      answer.question_id,
      answer.values?.[0]?.value,
    ]),
  );

const saveChanges = (page: Page) =>
  page.getByRole("button", { name: "Save Changes", exact: true });

for (const { type, create } of SUBJECTS) {
  test.describe(`Fill ${type} forms`, () => {
    test("refuses a save missing the required answer, then saves and shows the answers, and Back does not reopen the form", async ({
      page,
      request,
    }) => {
      const subject = await create(request);
      const form = await createForm(type, "active");
      const fillPath = subject.fillPath(form.id);
      const submissions = trackSubmissions(page);
      const observation = questionBlock(page, "Observation");
      const remarks = questionBlock(page, "Remarks");
      const observationAnswer = `Observed ${faker.string.alphanumeric(8)}`;
      const remarksAnswer = `Remark ${faker.string.alphanumeric(8)}`;

      const pickerUrl =
        await test.step("Open the form from the subject's Forms picker", () =>
          openFromPicker(page, subject, form));

      await test.step("Saving without the required answer names the question, without a request", async () => {
        await remarks.getByRole("textbox").fill(remarksAnswer);
        await saveChanges(page).click();
        await expectToast(page, "Validation failed");
        await expect(
          observation.getByText("This field is required"),
        ).toBeVisible();
        await expect(remarks.getByText("This field is required")).toHaveCount(
          0,
        );
        // Save stays disabled while a submit is in flight, so once it is
        // enabled again any request it sent has been recorded.
        await expect(saveChanges(page)).toBeEnabled();
        expect(submissions).toHaveLength(0);
        await expect(page).toHaveURL((url) => url.pathname === fillPath);
      });

      await test.step("Answering the required question saves the form once", async () => {
        await observation.getByRole("textbox").fill(observationAnswer);
        await saveChanges(page).click();
        await expectToast(page, "Questionnaire submitted successfully");
        await page.waitForURL((url) => url.pathname === subject.exitPath);
        expect(submissions).toHaveLength(1);
        const saved = await subject.listResponses(form.id);
        expect(saved).toHaveLength(1);
        expect(saved[0].status).toBe("completed");
        expect(answersOf(saved[0])).toEqual({
          [form.observationId]: observationAnswer,
          [form.remarksId]: remarksAnswer,
        });
      });

      await test.step("Back returns to where the form was opened, not to the saved form", async () => {
        await page.goBack();
        await expect(page).toHaveURL(pickerUrl);
        await expect(observation).toHaveCount(0);
      });

      const viewer =
        await test.step("The saved answer shows with the subject's responses", async () =>
          subject.expectResponseShown(page, form, observationAnswer));

      if (viewer) {
        await test.step("The saved response can be marked entered in error", async () => {
          await viewer
            .getByRole("button", {
              name: "Mark as entered in error",
              exact: true,
            })
            .click();
          await page
            .getByRole("alertdialog")
            .getByRole("button", { name: /^Confirm\b/ })
            .click();
          await expectToast(
            page,
            "Questionnaire response marked as entered in error",
          );
          await expect(
            viewer.getByText("Entered in Error", { exact: true }),
          ).toBeVisible();
          const [saved] = await subject.listResponses(form.id);
          expect(saved.status).toBe("entered_in_error");
          expect(answersOf(saved)[form.observationId]).toBe(observationAnswer);
        });
      }
    });

    test("an empty Save, Cancel, Close, Minimize and Back keep or discard the answers as they say, and save nothing", async ({
      page,
      request,
    }) => {
      const subject = await create(request);
      // Nothing required, so an empty Save reaches the "nothing to submit"
      // check instead of the required-answer one.
      const form = await createForm(type, "active", { required: false });
      const fillPath = subject.fillPath(form.id);
      const submissions = trackSubmissions(page);
      const observation = questionBlock(page, "Observation").getByRole(
        "textbox",
      );
      const answer = `Unsaved ${faker.string.alphanumeric(8)}`;
      const closeButton = page.getByRole("button", {
        name: "Close",
        exact: true,
      });
      const cancelButton = page.getByRole("button", {
        name: "Cancel",
        exact: true,
      });
      const discardPrompt = page.getByRole("alertdialog", {
        name: "Close and discard draft",
      });
      const resumePrompt = page.getByText(/You have an unsaved entry from/);
      const openFill = () => openFromPicker(page, subject, form);
      const expectExited = () =>
        page.waitForURL((url) => url.pathname === subject.exitPath);

      await test.step("Save with nothing answered is refused without a request", async () => {
        await openFill();
        await saveChanges(page).click();
        await expectToast(
          page,
          "Nothing to submit yet — answer at least one question",
        );
        await expect(saveChanges(page)).toBeEnabled();
        expect(submissions).toHaveLength(0);
        await expect(page).toHaveURL((url) => url.pathname === fillPath);
      });

      await test.step("Close and Cancel leave an untouched form without asking", async () => {
        await closeButton.click();
        await expectExited();
        await openFill();
        await cancelButton.click();
        await expectExited();
        await expect(discardPrompt).toHaveCount(0);
      });

      await test.step("Cancel with answers asks first, and Cancel in the prompt keeps them", async () => {
        await openFill();
        await observation.fill(answer);
        await cancelButton.click();
        await expect(discardPrompt).toBeVisible();
        await discardPrompt
          .getByRole("button", { name: "Cancel", exact: true })
          .click();
        await expect(discardPrompt).toBeHidden();
        await expect(page).toHaveURL((url) => url.pathname === fillPath);
        await expect(observation).toHaveValue(answer);
      });

      await test.step("Back with answers asks first, and staying keeps them", async () => {
        const leave = page.waitForEvent("dialog");
        // The form was opened in the app, so Back is an in-app navigation
        // and the router asks first.
        await page.evaluate(() => window.history.back());
        const prompt = await leave;
        expect(prompt.type()).toBe("confirm");
        expect(prompt.message()).toBe(
          "You have unsaved changes. Are you sure you want to leave?",
        );
        await prompt.dismiss();
        await expect(page).toHaveURL((url) => url.pathname === fillPath);
        await expect(observation).toHaveValue(answer);
      });

      await test.step("Minimize keeps the answers as a draft without saving", async () => {
        await expect.poll(() => draftFormNoteText(page, form.id)).toBe(answer);
        await page
          .getByRole("button", { name: "Minimize", exact: true })
          .click();
        await expectExited();
        expect(submissions).toHaveLength(0);
      });

      await test.step("Reopening offers the draft, and Resume brings the answers back", async () => {
        await openFill();
        await expect(resumePrompt).toBeVisible();
        await page.getByRole("button", { name: "Resume", exact: true }).click();
        await expect(observation).toHaveValue(answer);
        await expect(resumePrompt).toBeHidden();
      });

      await test.step("Close with a draft asks first, and Discard drops it", async () => {
        await closeButton.click();
        await expect(discardPrompt).toBeVisible();
        await discardPrompt.getByRole("button", { name: /^Discard\b/ }).click();
        await expectExited();
        await settleAutosaveDebounce(page);
        expect(await fillDraftCount(page)).toBe(0);
      });

      await test.step("Reopening starts empty, and nothing was saved", async () => {
        await openFill();
        await expect(observation).toHaveValue("");
        await expect(resumePrompt).toHaveCount(0);
        expect(submissions).toHaveLength(0);
        expect(await subject.listResponses(form.id)).toHaveLength(0);
      });
    });

    for (const status of ["draft", "retired"] as const) {
      test(`a ${status} form is not offered, and its fill page refuses to save`, async ({
        page,
        request,
      }) => {
        const subject = await create(request);
        const form = await createForm(type, status);
        const fillPath = subject.fillPath(form.id);
        const observation = questionBlock(page, "Observation").getByRole(
          "textbox",
        );
        const answer = `Inactive ${faker.string.alphanumeric(8)}`;

        await test.step("The subject's Forms picker does not offer it", async () => {
          const search = await subject.openPicker(page);
          await searchForms(page, search, form.title);
          await expect(page.getByText(/^No results( found)?$/i)).toBeVisible();
          await expect(
            page.getByRole("option", { name: form.title }),
          ).toHaveCount(0);
        });

        await test.step("Its fill page opens directly, but the save is refused", async () => {
          await page.goto(fillPath);
          await observation.fill(answer);
          await saveChanges(page).click();
          await expectToast(page, "Failed to submit questionnaire");
          await expect(
            page
              .getByRole("alert")
              .filter({ hasText: "Failed to submit questionnaire" }),
          ).toContainText("Questionnaire is inactive");
        });

        await test.step("The answer stays on the page and nothing is saved", async () => {
          await expect(page).toHaveURL((url) => url.pathname === fillPath);
          await expect(observation).toHaveValue(answer);
          expect(await subject.listResponses(form.id)).toHaveLength(0);
        });
      });
    }
  });
}
