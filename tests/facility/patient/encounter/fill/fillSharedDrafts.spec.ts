import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import {
  createResponseForm,
  listResponses,
  type ResponseForm,
} from "tests/helper/questionnaireResponses";
import { questionBlock } from "tests/helper/questionnaireV2";
import {
  apiRequest,
  createRoleUser,
  newSignedInPage,
} from "tests/helper/roleUser";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/nurse.json" });

/**
 * A draft that one user saves on an encounter form ("Save as Draft") is a
 * server draft that every user with access to the encounter sees on its
 * Overview under "Draft Forms", marked "Shared". A nurse continues a
 * doctor's draft with the doctor's answers and submits it, or discards
 * another; either way the row is gone for both of them. Each test has its
 * own patient, encounter and forms of the facility.
 *
 * Server drafts need the app BUILT with REACT_ENABLE_QUESTIONNAIRE_DRAFT=true
 * (Vite inlines it). As in fillServerDraft.spec.ts, the spec skips when the
 * served app has no "Save as Draft", and fails if the flag is set for the
 * run but the button is missing.
 */
const flagRequested = process.env.REACT_ENABLE_QUESTIONNAIRE_DRAFT === "true";

const complaintInput = (page: Page) =>
  questionBlock(page, "Chief complaint").getByRole("textbox");

const draftFormsHeading = (page: Page) =>
  page.getByRole("heading", { name: "Draft Forms" });

function serverDraftRow(page: Page, draftId: string) {
  return page.locator(
    `[data-draft-source="server"][data-draft-id="${draftId}"]`,
  );
}

/** Answers Chief complaint on the form and saves it as a server draft. */
async function saveDraft(
  page: Page,
  fillUrl: string,
  answer: string,
): Promise<string> {
  await page.goto(fillUrl);
  await complaintInput(page).fill(answer);
  await expect(
    page.getByRole("button", { name: "Save Changes" }),
  ).toBeVisible();
  const saveAsDraft = page.getByRole("button", { name: "Save as Draft" });
  if (!(await saveAsDraft.isVisible())) {
    if (flagRequested) {
      throw new Error(
        'REACT_ENABLE_QUESTIONNAIRE_DRAFT=true but the app renders no "Save as Draft"',
      );
    }
    test.skip(true, "the built app has questionnaire server drafts disabled");
  }
  const created = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/v1/form_submission/" &&
      response.request().method() === "POST",
  );
  await saveAsDraft.click();
  const response = await created;
  expect(response.ok()).toBe(true);
  await expectToast(page, "Draft saved successfully");
  await expect(page).toHaveURL(/\/updates$/);
  return ((await response.json()) as { id: string }).id;
}

/** Reloads the Overview and waits until it has listed the server drafts again. */
async function reloadDraftList(page: Page, encounterUrl: string) {
  const listed = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/v1/form_submission/" &&
      response.request().method() === "GET" &&
      response.ok(),
  );
  await page.goto(`${encounterUrl}/updates`);
  await listed;
}

async function draftStatus(draftId: string) {
  return (
    await apiRequest<{ status: string }>(`/api/v1/form_submission/${draftId}/`)
  ).status;
}

test.describe("Shared server drafts", () => {
  let doctorPage: Page;
  let closeDoctor: () => Promise<void>;
  let patientId: string;
  let encounterUrl: string;
  let form: ResponseForm;

  test.beforeEach(async ({ browser }) => {
    const encounter = await createQuestionnaireEncounter(getFacilityId());
    patientId = encounter.patientId;
    encounterUrl = `/facility/${getFacilityId()}/patient/${patientId}/encounter/${encounter.encounterId}`;
    form = await createResponseForm({
      title: `Shared draft ${faker.string.alphanumeric(8)}`,
      visibleToFacilityStaff: true,
    });
    const doctor = await createRoleUser({ role: "Doctor" });
    const { context, page } = await newSignedInPage(browser, doctor);
    doctorPage = page;
    closeDoctor = () => context.close();
  });

  test.afterEach(async () => {
    await closeDoctor();
  });

  test("a nurse continues a doctor's draft with the doctor's answers, and submitting removes it for both", async ({
    page,
  }) => {
    const answer = `Breathless on exertion ${faker.string.alphanumeric(6)}`;
    const draftId = await saveDraft(
      doctorPage,
      `${encounterUrl}/questionnaire/${form.id}`,
      answer,
    );
    // The doctor's own Overview lists it too.
    await expect(serverDraftRow(doctorPage, draftId)).toBeVisible();

    await test.step("The nurse sees the doctor's draft under Draft Forms, as Shared", async () => {
      await page.goto(`${encounterUrl}/updates`);
      await expect(draftFormsHeading(page)).toBeVisible();
      const row = serverDraftRow(page, draftId);
      await expect(row).toBeVisible();
      await expect(row).toContainText(form.title);
      await expect(row).toContainText("Shared");
    });

    await test.step("Continue opens the form with the doctor's answers", async () => {
      await serverDraftRow(page, draftId)
        .getByRole("link", { name: /^Continue/ })
        .click();
      await expect(page).toHaveURL(new RegExp(`continue_draft=${draftId}`));
      await expect(complaintInput(page)).toHaveValue(answer);
    });

    await test.step("Submitting it removes the row for the nurse", async () => {
      await page.getByRole("button", { name: "Save Changes" }).click();
      await expectToast(page, "Questionnaire submitted successfully");
      await expect(page).toHaveURL(`${encounterUrl}/updates`);
      await expect(serverDraftRow(page, draftId)).toHaveCount(0);
      expect(await draftStatus(draftId)).toBe("submitted");
      const [response] = await listResponses(patientId);
      expect(response.responses[0].values[0].value).toBe(answer);
    });

    await test.step("…and for the doctor", async () => {
      await reloadDraftList(doctorPage, encounterUrl);
      await expect(serverDraftRow(doctorPage, draftId)).toHaveCount(0);
    });
  });

  test("a nurse discards a doctor's draft, and it disappears for both", async ({
    page,
  }) => {
    const draftId = await saveDraft(
      doctorPage,
      `${encounterUrl}/questionnaire/${form.id}`,
      `Discard me ${faker.string.alphanumeric(6)}`,
    );
    // The doctor's own Overview lists it too.
    await expect(serverDraftRow(doctorPage, draftId)).toBeVisible();

    await test.step("Discard asks first, then removes the row", async () => {
      await page.goto(`${encounterUrl}/updates`);
      const row = serverDraftRow(page, draftId);
      await expect(row).toContainText("Shared");
      await row.getByRole("button", { name: /^Discard / }).click();
      const confirmation = page.getByRole("alertdialog");
      await expect(confirmation).toHaveAccessibleName(/^discard draft form$/i);
      await confirmation.getByRole("button", { name: /^Discard\b/ }).click();
      await expect(row).toHaveCount(0);
      expect(await draftStatus(draftId)).toBe("entered_in_error");
    });

    await test.step("The doctor no longer sees it", async () => {
      await reloadDraftList(doctorPage, encounterUrl);
      await expect(serverDraftRow(doctorPage, draftId)).toHaveCount(0);
      expect(await listResponses(patientId)).toHaveLength(0);
    });
  });
});
