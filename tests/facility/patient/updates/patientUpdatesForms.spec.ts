import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import {
  adminDisplayName,
  answerRow,
  createResponseForm,
  doctorPermissionsWithout,
  listResponses,
  type ResponseForm,
  submitResponse,
  updatesCard,
} from "tests/helper/questionnaireResponses";
import { questionBlock } from "tests/helper/questionnaireV2";
import { createRoleUser, newSignedInPage } from "tests/helper/roleUser";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

/**
 * Patient forms on the patient's Updates tab
 * (`flows/clinical/questionnaire-response/fill-a-form` and
 * `resume-a-draft-form`, patient subject): Add Patient Updates → "Select a
 * questionnaire to fill" → Add Forms. A patient-form response is listed on
 * Updates only, never on an encounter's Responses tab or the clinical
 * history. The form is a patient-subject questionnaire made through the API
 * (the fixtures have none).
 */

test.use({ storageState: "tests/.auth/user.json" });

const patientPath = (patientId: string) =>
  `/facility/${getFacilityId()}/patient/${patientId}`;

async function openUpdates(page: Page, patientId: string) {
  await page.goto(`${patientPath(patientId)}/updates`);
  await expect(page.getByRole("tab", { name: "Updates" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(
    page.getByRole("heading", { name: "Updates", level: 2 }),
  ).toBeVisible();
}

/** Add Patient Updates → Add Forms → the form; returns on its fill page. */
async function pickFormFromUpdates(page: Page, form: ResponseForm) {
  await page.getByRole("link", { name: "Add Patient Updates" }).click();
  await expect(page).toHaveURL(/\/questionnaire$/);
  await expect(
    page.getByRole("heading", { name: "Select a questionnaire to fill" }),
  ).toBeVisible();
  const picker = page.getByRole("combobox", {
    name: "Select a questionnaire to fill",
  });
  await expect(picker).toHaveText("Add Forms");
  await picker.click();
  const dialog = page.getByRole("dialog", { name: "Forms", exact: true });
  await dialog.getByRole("combobox", { name: "Search Forms" }).fill(form.title);
  await dialog.getByRole("option", { name: form.title }).click();
  await expect(page).toHaveURL(new RegExp(`/questionnaire/${form.id}$`));
  await expect(
    page.getByRole("heading", { name: form.title, level: 2 }),
  ).toBeVisible();
}

const complaintInput = (page: Page) =>
  questionBlock(page, "Chief complaint").getByRole("textbox");

test.describe("Patient forms on Updates", () => {
  test("fills a patient form from Updates and lists it only there", async ({
    page,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(getFacilityId());
    const form = await createResponseForm({
      title: `Home visit ${stamp}`,
      subjectType: "patient",
    });
    const answer = `Lives with daughter ${stamp}`;
    const note = `Told by neighbour ${stamp}`;
    const admin = await adminDisplayName();

    await test.step("Add Patient Updates opens the form picker", async () => {
      await openUpdates(page, patientId);
      await expect(page.getByText("No responses found")).toBeVisible();
      await pickFormFromUpdates(page, form);
    });

    await test.step("answer with a note and save", async () => {
      await complaintInput(page).fill(answer);
      await questionBlock(page, "Chief complaint")
        .getByRole("button", { name: "Add note" })
        .click();
      await page.getByPlaceholder("Add note").fill(note);
      await page.keyboard.press("Escape");
      await page
        .getByRole("button", { name: "Save Changes", exact: true })
        .click();
      await expectToast(page, "Questionnaire submitted successfully");
      await expect(page).toHaveURL(
        new RegExp(`/patient/${patientId}/updates$`),
      );
    });

    await test.step("Updates lists the response with its answer, note and author", async () => {
      const card = updatesCard(page, form.title);
      await expect(card).toHaveCount(1);
      await expect(answerRow(card, "Chief complaint")).toContainText(answer);
      await expect(answerRow(card, "Pain score")).toHaveCount(0);
      await expect(card).toContainText(`filed by ${admin}`);
      await answerRow(card, "Chief complaint")
        .getByRole("button", { name: "See Note" })
        .click();
      await expect(page.getByRole("dialog").getByText(note)).toBeVisible();
      await page.keyboard.press("Escape");

      const [response] = await listResponses(patientId);
      expect(response.encounter).toBeNull();
    });

    await test.step("an encounter's Responses tab and the clinical history do not list it", async () => {
      await page.goto(
        `${patientPath(patientId)}/encounter/${encounterId}/responses`,
      );
      const panel = page.getByRole("tabpanel", { name: "Responses" });
      await expect(panel.getByText("No responses found")).toHaveCount(2);
      await expect(page.getByText(answer)).toHaveCount(0);

      await page.goto(`${patientPath(patientId)}/history/responses`);
      await expect(
        page
          .getByRole("tabpanel", { name: "Responses" })
          .getByText("No responses found"),
      ).toHaveCount(2);
      await expect(page.getByText(answer)).toHaveCount(0);
    });
  });

  test("a minimized patient-form draft resumes from Add Patient Updates and saves to Updates", async ({
    page,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const { patientId } = await createQuestionnaireEncounter(getFacilityId());
    const form = await createResponseForm({
      title: `Draft visit ${stamp}`,
      subjectType: "patient",
    });
    const answer = `Uses a walker ${stamp}`;

    await openUpdates(page, patientId);
    await pickFormFromUpdates(page, form);
    await complaintInput(page).fill(answer);
    await page.getByRole("button", { name: "Minimize", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/patient/${patientId}/updates$`));
    // Nothing was submitted.
    await expect(page.getByText("No responses found")).toBeVisible();
    expect(await listResponses(patientId)).toHaveLength(0);

    await pickFormFromUpdates(page, form);
    await expect(
      page.getByText(
        /^You have an unsaved entry from .+\. Resume where you left off\?$/,
      ),
    ).toBeVisible();
    await expect(complaintInput(page)).toHaveValue("");
    await page.getByRole("button", { name: "Resume", exact: true }).click();
    await expect(complaintInput(page)).toHaveValue(answer);

    await page
      .getByRole("button", { name: "Save Changes", exact: true })
      .click();
    await expectToast(page, "Questionnaire submitted successfully");
    await expect(page).toHaveURL(new RegExp(`/patient/${patientId}/updates$`));
    await expect(
      answerRow(updatesCard(page, form.title), "Chief complaint"),
    ).toContainText(answer);
    expect(await listResponses(patientId)).toHaveLength(1);
  });

  test("a user who can view but not submit patient forms sees Updates without Add Patient Updates", async ({
    browser,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const { patientId } = await createQuestionnaireEncounter(getFacilityId());
    const form = await createResponseForm({
      title: `View only ${stamp}`,
      subjectType: "patient",
    });
    const answer = `Visible answer ${stamp}`;
    await submitResponse(form, { patientId, answers: { complaint: answer } });
    const user = await createRoleUser({
      permissions: await doctorPermissionsWithout(
        "can_submit_patient_questionnaire",
      ),
    });
    const { context, page } = await newSignedInPage(browser, user);
    try {
      await openUpdates(page, patientId);
      await expect(
        answerRow(updatesCard(page, form.title), "Chief complaint"),
      ).toContainText(answer);
      await expect(
        page.getByRole("link", { name: "Add Patient Updates" }),
      ).toHaveCount(0);
    } finally {
      await context.close();
    }
  });

  test("a user without permission to view patient forms has no Updates tab, and its URL shows nothing", async ({
    browser,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const { patientId } = await createQuestionnaireEncounter(getFacilityId());
    const form = await createResponseForm({
      title: `Hidden ${stamp}`,
      subjectType: "patient",
    });
    const answer = `Hidden answer ${stamp}`;
    await submitResponse(form, { patientId, answers: { complaint: answer } });
    const user = await createRoleUser({
      permissions: await doctorPermissionsWithout(
        "can_view_questionnaire_responses",
        "can_submit_patient_questionnaire",
      ),
    });
    const { context, page } = await newSignedInPage(browser, user);
    try {
      await page.goto(`${patientPath(patientId)}/demography`);
      await expect(
        page.getByRole("tab", { name: "Demography" }),
      ).toHaveAttribute("aria-selected", "true");
      await expect(page.getByRole("tab", { name: "Updates" })).toHaveCount(0);

      // The Updates URL renders no tab content: no list, no heading and no
      // Add Patient Updates. (The tab's own "no permission" toast and
      // redirect, patientUpdates.tsx:27-35, cannot run: a hidden tab is
      // never rendered.)
      await page.goto(`${patientPath(patientId)}/updates`);
      await expect(page.getByRole("tab", { name: "Demography" })).toBeVisible();
      await expect(page.getByRole("tab", { name: "Updates" })).toHaveCount(0);
      await expect(
        page.getByRole("heading", { name: "Updates", level: 2 }),
      ).toHaveCount(0);
      await expect(
        page.getByRole("region", { name: "Questionnaire Responses" }),
      ).toHaveCount(0);
      await expect(
        page.getByRole("link", { name: "Add Patient Updates" }),
      ).toHaveCount(0);
      await expect(page.getByText(answer)).toHaveCount(0);
    } finally {
      await context.close();
    }
  });
});
