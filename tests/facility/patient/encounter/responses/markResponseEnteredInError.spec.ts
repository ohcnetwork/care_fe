import { faker } from "@faker-js/faker";
import { expect, type Locator, test } from "@playwright/test";
import { setEncounterStatus } from "tests/helper/encounter";
import {
  listObservations,
  submitObservationAnswers,
} from "tests/helper/observations";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import {
  answerRow,
  createResponseForm,
  doctorPermissionsWithout,
  listResponses,
  openResponseActions,
  responseCard,
  submitResponse,
  updatesCard,
} from "tests/helper/questionnaireResponses";
import { createRoleUser, newSignedInPage } from "tests/helper/roleUser";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

/**
 * Marking a response as entered in error
 * (`flows/clinical/questionnaire-response/mark-a-response-as-entered-in-error`).
 * The response stays in the list, faded and collapsed under an "Entered in
 * Error" badge, and its observations are marked entered in error too. Only an
 * open encounter's own responses (and patient-form responses on Updates)
 * offer the action, and the server refuses it to a user who cannot submit
 * encounter forms.
 */

test.use({ storageState: "tests/.auth/user.json" });

const WARNING =
  "This action cannot be undone. The questionnaire response will be marked as entered in error and will appear as invalid in the system.";

const patientPath = (patientId: string) =>
  `/facility/${getFacilityId()}/patient/${patientId}`;

async function chooseMarkAsEnteredInError(card: Locator): Promise<Locator> {
  const menu = await openResponseActions(card);
  await menu
    .getByRole("menuitem", { name: "Mark as entered in error" })
    .click();
  const dialog = card.page().getByRole("alertdialog", {
    name: "Mark as entered in error",
  });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function expectEnteredInError(card: Locator, question: string) {
  await expect(
    card.getByText("Entered in Error", { exact: true }),
  ).toBeVisible();
  await expect(answerRow(card, question)).toHaveCount(0);
  await expect(card.getByRole("button", { name: "More Actions" })).toHaveCount(
    0,
  );
}

test.describe("Mark a questionnaire response as entered in error", () => {
  test("marks an encounter response entered in error from the Responses tab", async ({
    page,
  }) => {
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(getFacilityId());
    const { responseId } = await submitObservationAnswers(
      { patientId, encounterId },
      { heartRate: 88, temperature: "37.2" },
    );
    const before = await listObservations(patientId, {
      encounter: encounterId,
    });
    expect(before.map(({ status }) => status)).toEqual(["final", "final"]);

    await page.goto(
      `${patientPath(patientId)}/encounter/${encounterId}/responses`,
    );
    const card = responseCard(page, responseId);
    await expect(answerRow(card, "Heart rate")).toContainText("88");

    await test.step("the confirmation explains it cannot be undone; Cancel keeps the response", async () => {
      const dialog = await chooseMarkAsEnteredInError(card);
      await expect(dialog).toContainText(WARNING);
      await dialog.getByRole("button", { name: "Cancel" }).click();
      await expect(dialog).toBeHidden();
      await expect(card.getByText("Entered in Error")).toHaveCount(0);
      await expect(answerRow(card, "Heart rate")).toContainText("88");
    });

    await test.step("Confirm marks it: badge, collapsed, no actions", async () => {
      const dialog = await chooseMarkAsEnteredInError(card);
      await dialog.getByRole("button", { name: "Confirm" }).click();
      await expectToast(
        page,
        "Questionnaire response marked as entered in error",
      );
      await expect(dialog).toBeHidden();
      await expectEnteredInError(card, "Heart rate");
    });

    await test.step("it stays marked after a reload, with its observations", async () => {
      await page.reload();
      await expectEnteredInError(responseCard(page, responseId), "Heart rate");
      const [response] = await listResponses(patientId, {
        encounter: encounterId,
      });
      expect(response).toMatchObject({
        id: responseId,
        status: "entered_in_error",
      });
      const after = await listObservations(patientId, {
        encounter: encounterId,
      });
      expect(after).toHaveLength(2);
      expect(after.map(({ status }) => status)).toEqual([
        "entered_in_error",
        "entered_in_error",
      ]);
    });
  });

  test("marks a patient-form response entered in error on Updates", async ({
    page,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const { patientId } = await createQuestionnaireEncounter(getFacilityId());
    const form = await createResponseForm({
      title: `Patient error ${stamp}`,
      subjectType: "patient",
    });
    const responseId = await submitResponse(form, {
      patientId,
      answers: { complaint: `Lives alone ${stamp}` },
    });

    const card = updatesCard(page, form.title);

    await test.step("Updates shows the patient-form response", async () => {
      await page.goto(`${patientPath(patientId)}/updates`);
      await expect(answerRow(card, "Chief complaint")).toContainText(
        `Lives alone ${stamp}`,
      );
    });

    await test.step("Confirm marks it entered in error", async () => {
      const dialog = await chooseMarkAsEnteredInError(card);
      await expect(dialog).toContainText(WARNING);
      await dialog.getByRole("button", { name: "Confirm" }).click();
      await expectToast(
        page,
        "Questionnaire response marked as entered in error",
      );
      await expectEnteredInError(card, "Chief complaint");
    });

    await test.step("It stays marked after a reload", async () => {
      await page.reload();
      await expectEnteredInError(
        updatesCard(page, form.title),
        "Chief complaint",
      );
      const [response] = await listResponses(patientId);
      expect(response).toMatchObject({
        id: responseId,
        status: "entered_in_error",
      });
    });
  });

  test("clinical history and a closed encounter offer no Mark as entered in error", async ({
    page,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(getFacilityId());
    const form = await createResponseForm({ title: `Read only ${stamp}` });
    const responseId = await submitResponse(form, {
      patientId,
      encounterId,
      answers: { complaint: `Settled ${stamp}` },
    });

    await test.step("the clinical history offers only printing", async () => {
      await page.goto(`${patientPath(patientId)}/history/responses`);
      const menu = await openResponseActions(responseCard(page, responseId));
      await expect(
        menu.getByRole("menuitem", { name: "Print this response" }),
      ).toBeVisible();
      await expect(
        menu.getByRole("menuitem", {
          name: `Print all ${form.title} responses`,
        }),
      ).toBeVisible();
      await expect(
        menu.getByRole("menuitem", { name: "Mark as entered in error" }),
      ).toHaveCount(0);
      await expect(
        menu.getByRole("menuitem", { name: "Amend response" }),
      ).toHaveCount(0);
      await page.keyboard.press("Escape");
    });

    await test.step("a closed encounter's Responses tab offers only printing", async () => {
      await setEncounterStatus(encounterId, "completed");
      await page.goto(
        `${patientPath(patientId)}/encounter/${encounterId}/responses`,
      );
      await expect(
        page.getByRole("button", { name: "Status History: Completed" }),
      ).toBeVisible();
      const menu = await openResponseActions(responseCard(page, responseId));
      await expect(
        menu.getByRole("menuitem", { name: "Print this response" }),
      ).toBeVisible();
      await expect(
        menu.getByRole("menuitem", { name: "Mark as entered in error" }),
      ).toHaveCount(0);
      await expect(
        menu.getByRole("menuitem", { name: "Amend response" }),
      ).toHaveCount(0);
    });

    const [response] = await listResponses(patientId);
    expect(response.status).toBe("completed");
  });

  test("a refused change keeps the response valid", async ({ browser }) => {
    // The edit window (120 minutes) cannot pass in a test, so the refusal
    // comes from the other server rule: the user may read the encounter but
    // not submit its forms. The UI still offers the action to this user.
    const stamp = faker.string.alphanumeric(8);
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(getFacilityId());
    const form = await createResponseForm({
      title: `Refused ${stamp}`,
      visibleToFacilityStaff: true,
    });
    const responseId = await submitResponse(form, {
      patientId,
      encounterId,
      answers: { complaint: `Keep me ${stamp}` },
    });
    const user = await createRoleUser({
      permissions: await doctorPermissionsWithout(
        "can_submit_encounter_questionnaire",
      ),
    });
    const { context, page } = await newSignedInPage(browser, user);
    try {
      await test.step("Marking it entered in error is refused and the response stays valid", async () => {
        await page.goto(
          `${patientPath(patientId)}/encounter/${encounterId}/responses`,
        );
        const card = responseCard(page, responseId);
        const dialog = await chooseMarkAsEnteredInError(card);
        await dialog.getByRole("button", { name: "Confirm" }).click();
        await expectToast(
          page,
          "Permission Denied to update encounter questionnaire",
        );
        await expect(dialog).toBeHidden();
        await expect(card.getByText("Entered in Error")).toHaveCount(0);
        await expect(answerRow(card, "Chief complaint")).toContainText(
          `Keep me ${stamp}`,
        );
      });

      await test.step("After a reload the response is still valid", async () => {
        await page.reload();
        await expect(
          answerRow(responseCard(page, responseId), "Chief complaint"),
        ).toContainText(`Keep me ${stamp}`);
        await expect(
          responseCard(page, responseId).getByText("Entered in Error"),
        ).toHaveCount(0);
        const [response] = await listResponses(patientId);
        expect(response.status).toBe("completed");
      });
    } finally {
      await context.close();
    }
  });
});
