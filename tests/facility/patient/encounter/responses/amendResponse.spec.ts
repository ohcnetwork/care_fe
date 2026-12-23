import { faker } from "@faker-js/faker";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import {
  answerRow,
  createResponseForm,
  listResponses,
  openResponseActions,
  responseCard,
  submitResponse,
  updatesCard,
} from "tests/helper/questionnaireResponses";
import {
  openQuestionnaireStudio,
  saveStudioChanges,
  studioOutline,
} from "tests/helper/questionnaireStudio";
import { questionBlock } from "tests/helper/questionnaireV2";
import {
  apiRequest,
  createRoleUser,
  type Credentials,
  newSignedInPage,
  type RoleUser,
} from "tests/helper/roleUser";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

/**
 * Amending a submitted response as a doctor (not a super admin): the form
 * opens with the saved answers, and saving files a new response and marks
 * the original entered in error. A patient form is amended from the
 * patient's Updates tab; an encounter form from the encounter's Responses
 * tab, also after a question was deleted from the form. Amending is offered
 * only within the edit window (120 minutes by default) after the response
 * was filed.
 */

test.use({ storageState: "tests/.auth/user.json" });

/**
 * The edit window the app was built with, in minutes
 * (REACT_QUESTIONNAIRE_RESPONSE_EDIT_WINDOW_MINUTES, 120 by default).
 */
const EDIT_WINDOW_MINUTES =
  Number(process.env.REACT_QUESTIONNAIRE_RESPONSE_EDIT_WINDOW_MINUTES) || 120;

const AMENDING = "Amending a submitted response";
const SKIPPED_ONE =
  "1 saved answer could not be carried over because its question has changed or can't be edited on this form.";

let doctor: RoleUser;

test.beforeAll(async () => {
  doctor = await createRoleUser({ role: "Doctor" });
});

/**
 * The fixture doctor. Patient forms are instance forms, which a user other
 * than a superuser can open only through one of the form's organizations:
 * care-doctor holds the Doctor role in the "Doctor" role organization.
 */
const CARE_DOCTOR: Credentials = {
  username: "care-doctor",
  password: "Ohcn@123",
};

/** Lets the members of the "Doctor" role organization open the form. */
async function shareWithDoctors(questionnaireId: string) {
  const { results } = await apiRequest<{
    results: { id: string; name: string }[];
  }>("/api/v1/organization/?org_type=role&name=Doctor&limit=50");
  const doctors = results.find(({ name }) => name === "Doctor");
  if (!doctors) throw new Error('No "Doctor" role organization');
  await apiRequest(
    `/api/v1/questionnaire/${questionnaireId}/set_organizations/`,
    {
      body: { organizations: [doctors.id] },
    },
  );
}

const patientPath = (patientId: string) =>
  `/facility/${getFacilityId()}/patient/${patientId}`;

const complaintInput = (page: Page) =>
  questionBlock(page, "Chief complaint").getByRole("textbox");
const painInput = (page: Page) =>
  questionBlock(page, "Pain score").getByRole("spinbutton");

async function chooseAmend(card: Locator) {
  const menu = await openResponseActions(card);
  await menu
    .getByRole("menuitem", { name: "Amend response", exact: true })
    .click();
}

test.describe("Amend a submitted response as a doctor", () => {
  test("a patient-form response amended from Updates shows the new answer, and the original is entered in error", async ({
    browser,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const { patientId } = await createQuestionnaireEncounter(getFacilityId());
    const form = await createResponseForm({
      title: `Home visit ${stamp}`,
      subjectType: "patient",
    });
    await shareWithDoctors(form.id);
    const originalId = await submitResponse(form, {
      patientId,
      answers: { complaint: `Walks with a stick ${stamp}`, pain: 6 },
    });
    const { context, page } = await newSignedInPage(browser, CARE_DOCTOR);
    try {
      await test.step("More Actions > Amend response opens the form with its answers", async () => {
        await page.goto(`${patientPath(patientId)}/updates`);
        const card = updatesCard(page, form.title);
        await expect(answerRow(card, "Pain score")).toContainText("6");
        await chooseAmend(card);
        await expect(page).toHaveURL(
          new RegExp(
            `/patient/${patientId}/questionnaire/${form.id}\\?.*edit_response=${originalId}`,
          ),
        );
        await expect(page.getByText(AMENDING, { exact: true })).toBeVisible();
        await expect(complaintInput(page)).toHaveValue(
          `Walks with a stick ${stamp}`,
        );
        await expect(painInput(page)).toHaveValue("6");
      });

      await test.step("Change the pain score and save", async () => {
        await painInput(page).fill("3");
        await page.getByRole("button", { name: "Save Changes" }).click();
        await expectToast(page, "Response amended");
        await expect(page).toHaveURL(
          new RegExp(`/patient/${patientId}/updates$`),
        );
      });

      await test.step("Updates shows the amended answer; the original is entered in error", async () => {
        const cards = updatesCard(page, form.title);
        await expect(cards).toHaveCount(2);
        const original = cards.filter({ hasText: "Entered in Error" });
        await expect(original).toHaveCount(1);
        await expect(answerRow(original, "Pain score")).toHaveCount(0);
        const amended = cards.filter({ hasNotText: "Entered in Error" });
        await expect(answerRow(amended, "Pain score")).toContainText("3");
        await expect(answerRow(amended, "Chief complaint")).toContainText(
          `Walks with a stick ${stamp}`,
        );
        const responses = await listResponses(patientId);
        expect(
          responses.map(({ id, status }) => ({
            original: id === originalId,
            status,
          })),
        ).toEqual([
          { original: false, status: "completed" },
          { original: true, status: "entered_in_error" },
        ]);
      });
    } finally {
      await context.close();
    }
  });

  test("a response whose answered question was deleted amends with the other answers and says one was not carried over", async ({
    page,
    browser,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const facilityId = getFacilityId();
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId);
    const form = await createResponseForm({
      title: `Changed form ${stamp}`,
      visibleToFacilityStaff: true,
    });
    const originalId = await submitResponse(form, {
      patientId,
      encounterId,
      answers: { complaint: `Cough ${stamp}`, pain: 7 },
    });

    await test.step("The admin deletes the answered Pain score question in the studio", async () => {
      await openQuestionnaireStudio(
        page,
        form.id,
        `/facility/${facilityId}/settings/questionnaires`,
      );
      await studioOutline(page)
        .getByRole("button", { name: "Pain score", exact: true })
        .click();
      await page.getByRole("button", { name: "More options" }).click();
      await page.getByRole("menuitem", { name: "Delete question" }).click();
      await expect(
        studioOutline(page).getByRole("button", {
          name: "Pain score",
          exact: true,
        }),
      ).toHaveCount(0);
      await saveStudioChanges(page);
    });

    const { context, page: doctorPage } = await newSignedInPage(
      browser,
      doctor,
    );
    try {
      const card = responseCard(doctorPage, originalId);

      await test.step("Amend response opens with the other answer and the warning", async () => {
        await doctorPage.goto(
          `${patientPath(patientId)}/encounter/${encounterId}/responses`,
        );
        await expect(answerRow(card, "Pain score")).toContainText("7");
        await chooseAmend(card);
        await expect(
          doctorPage.getByText(AMENDING, { exact: true }),
        ).toBeVisible();
        await expect(
          doctorPage.getByText(SKIPPED_ONE, { exact: true }),
        ).toBeVisible();
        await expect(complaintInput(doctorPage)).toHaveValue(`Cough ${stamp}`);
        await expect(questionBlock(doctorPage, "Pain score")).toHaveCount(0);
      });

      await test.step("Saving a change marks the original entered in error", async () => {
        await complaintInput(doctorPage).fill(`Dry cough ${stamp}`);
        await doctorPage.getByRole("button", { name: "Save Changes" }).click();
        await expectToast(doctorPage, "Response amended");
        await doctorPage.goto(
          `${patientPath(patientId)}/encounter/${encounterId}/responses`,
        );
        await expect(
          card.getByText("Entered in Error", { exact: true }),
        ).toBeVisible();
        const responses = await listResponses(patientId, {
          encounter: encounterId,
        });
        expect(responses.map(({ status }) => status)).toEqual([
          "completed",
          "entered_in_error",
        ]);
        expect(responses[1].id).toBe(originalId);
        const [amended] = responses;
        expect(
          amended.responses.flatMap(({ values }) =>
            values.map(({ value }) => value),
          ),
        ).toEqual([`Dry cough ${stamp}`]);
        await expect(
          answerRow(responseCard(doctorPage, amended.id), "Chief complaint"),
        ).toContainText(`Dry cough ${stamp}`);
      });
    } finally {
      await context.close();
    }
  });
});

test.describe("The edit window of a response, as a doctor", () => {
  test("a response filed just now can be amended and marked entered in error", async ({
    browser,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(getFacilityId());
    const form = await createResponseForm({
      title: `Fresh ${stamp}`,
      visibleToFacilityStaff: true,
    });
    const toAmend = await submitResponse(form, {
      patientId,
      encounterId,
      answers: { complaint: `Amend me ${stamp}` },
    });
    const toMark = await submitResponse(form, {
      patientId,
      encounterId,
      answers: { complaint: `Mark me ${stamp}` },
    });
    const responsesUrl = `${patientPath(patientId)}/encounter/${encounterId}/responses`;
    const { context, page } = await newSignedInPage(browser, doctor);
    try {
      await test.step("Amend response is offered and saves", async () => {
        await page.goto(responsesUrl);
        await chooseAmend(responseCard(page, toAmend));
        await expect(page.getByText(AMENDING, { exact: true })).toBeVisible();
        await complaintInput(page).fill(`Amended ${stamp}`);
        await page.getByRole("button", { name: "Save Changes" }).click();
        await expectToast(page, "Response amended");
      });

      await test.step("Mark as entered in error > Confirm marks the other", async () => {
        await page.goto(responsesUrl);
        const card = responseCard(page, toMark);
        const menu = await openResponseActions(card);
        await menu
          .getByRole("menuitem", { name: "Mark as entered in error" })
          .click();
        await page
          .getByRole("alertdialog", { name: "Mark as entered in error" })
          .getByRole("button", { name: "Confirm" })
          .click();
        await expectToast(
          page,
          "Questionnaire response marked as entered in error",
        );
        await expect(
          card.getByText("Entered in Error", { exact: true }),
        ).toBeVisible();
      });

      const statuses = Object.fromEntries(
        (await listResponses(patientId, { encounter: encounterId })).map(
          ({ id, status }) => [id, status],
        ),
      );
      expect(statuses[toAmend]).toBe("entered_in_error");
      expect(statuses[toMark]).toBe("entered_in_error");
      expect(Object.values(statuses)).toContain("completed");
    } finally {
      await context.close();
    }
  });

  test("once the window has passed, Amend response is no longer offered", async ({
    browser,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(getFacilityId());
    const form = await createResponseForm({
      title: `Old ${stamp}`,
      visibleToFacilityStaff: true,
    });
    const responseId = await submitResponse(form, {
      patientId,
      encounterId,
      answers: { complaint: `Filed earlier ${stamp}` },
    });
    const { context, page } = await newSignedInPage(browser, doctor);
    try {
      // The backend stamps a response with the time it is filed, so the
      // response cannot be made older; the browser's clock moves past the
      // edit window instead.
      await page.clock.install({
        time: new Date(Date.now() + (EDIT_WINDOW_MINUTES + 5) * 60 * 1000),
      });
      await page.goto(
        `${patientPath(patientId)}/encounter/${encounterId}/responses`,
      );
      const card = responseCard(page, responseId);
      await expect(answerRow(card, "Chief complaint")).toContainText(
        `Filed earlier ${stamp}`,
      );
      const menu = await openResponseActions(card);
      await expect(
        menu.getByRole("menuitem", { name: "Print this response" }),
      ).toBeVisible();
      await expect(
        menu.getByRole("menuitem", { name: "Amend response" }),
      ).toHaveCount(0);
      await expect(
        menu.getByRole("menuitem", { name: "Mark as entered in error" }),
      ).toBeVisible();
    } finally {
      await context.close();
    }
  });
});
