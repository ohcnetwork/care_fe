import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import { createTestEncounter } from "tests/helper/encounter";
import { markResponseEnteredInError } from "tests/helper/observations";
import {
  printCalls,
  readPrintedText,
  readSharedPdfPages,
  shareCalls,
  stubWindowPrint,
} from "tests/helper/printPdf";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import {
  adminDisplayName,
  createResponseForm,
  MILLIGRAM,
  openResponseActions,
  responseCard,
  submitResponse,
  updatesCard,
} from "tests/helper/questionnaireResponses";
import { apiRequest } from "tests/helper/roleUser";
import { getFacilityId } from "tests/support/facilityId";

/**
 * Printing questionnaire responses
 * (`flows/clinical/questionnaire-response/print-a-questionnaire-response`).
 * The print page builds a PDF ("Questionnaire Response Logs"); the specs
 * read its text. "Print all" prints every response to the form, scoped to
 * the encounter inside an encounter and to the patient from the clinical
 * history, and leaves out responses marked entered in error (the v3.1 doc
 * says they print unmarked). An entered-in-error response offers no print
 * action, and its print page prints none of its answers.
 */

test.use({ storageState: "tests/.auth/user.json" });

const patientPath = (patientId: string) =>
  `/facility/${getFacilityId()}/patient/${patientId}`;

const printButton = (page: Page) =>
  page.getByRole("button", { name: /^Print/ });

/** Waits for the print preview's PDF and returns its text. */
async function printedText(page: Page): Promise<string> {
  await expect(
    page.getByRole("heading", { name: "Questionnaire Response Logs" }),
  ).toBeVisible();
  await expect(printButton(page)).toBeEnabled();
  return readPrintedText(page);
}

const occurrences = (text: string, part: string) => text.split(part).length - 1;

test.describe("Print questionnaire responses", () => {
  test("Print this response prints one response with Created By and its answers", async ({
    page,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(getFacilityId());
    const form = await createResponseForm({ title: `Print one ${stamp}` });
    const otherAnswer = `Cough ${stamp}`;
    await submitResponse(form, {
      patientId,
      encounterId,
      answers: { complaint: otherAnswer, pain: 2 },
    });
    const note = `phone ${stamp}`;
    const printed = await submitResponse(form, {
      patientId,
      encounterId,
      answers: { complaint: `Fever ${stamp}`, pain: 7, unit: MILLIGRAM },
      notes: { complaint: note },
    });
    const [admin, patient] = await Promise.all([
      adminDisplayName(),
      apiRequest<{ name: string }>(`/api/v1/patient/${patientId}/`),
    ]);
    await stubWindowPrint(page, { canShare: false });

    const responsesUrl = `${patientPath(patientId)}/encounter/${encounterId}/responses`;

    await test.step("Print this response opens its print page", async () => {
      await page.goto(responsesUrl);
      const menu = await openResponseActions(responseCard(page, printed));
      await menu.getByRole("menuitem", { name: "Print this response" }).click();
      await expect(page).toHaveURL(
        new RegExp(
          `/encounter/${encounterId}/questionnaire_response/${printed}/print$`,
        ),
      );
    });

    await test.step("The PDF has only that response, with Created By and its answers", async () => {
      const text = await printedText(page);
      for (const expected of [
        "QUESTIONNAIRE RESPONSE LOGS",
        `Patient : ${patient.name}`,
        form.title,
        `Created By: ${admin}`,
        `Chief complaint Fever ${stamp} (${note})`,
        "Pain score 7",
        `Dose unit ${MILLIGRAM.display}`,
      ]) {
        expect(text).toContain(expected);
      }
      expect(occurrences(text, "Created By:")).toBe(1);
      expect(text).not.toContain(otherAnswer);
    });

    await test.step("Print prints the PDF", async () => {
      await printButton(page).click();
      await expect.poll(() => printCalls(page)).toHaveLength(1);
    });

    await test.step("Back returns to the Responses tab", async () => {
      await page.getByRole("button", { name: /^Back/ }).click();
      await expect(page).toHaveURL(new RegExp(`${responsesUrl}$`));
      await expect(responseCard(page, printed)).toBeVisible();
    });
  });

  test("Print all is encounter-scoped in an encounter, patient-wide from clinical history, and leaves out entered-in-error responses", async ({
    page,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const facilityId = getFacilityId();
    const { patientId, encounterId: firstEncounter } =
      await createQuestionnaireEncounter(facilityId);
    const secondEncounter = await createTestEncounter(facilityId, patientId);
    const form = await createResponseForm({ title: `Print all ${stamp}` });
    const firstAnswer = `First visit ${stamp}`;
    const secondAnswer = `Second visit ${stamp}`;
    const wrongAnswer = `Wrong entry ${stamp}`;
    await submitResponse(form, {
      patientId,
      encounterId: firstEncounter,
      answers: { complaint: firstAnswer },
    });
    const wrong = await submitResponse(form, {
      patientId,
      encounterId: secondEncounter,
      answers: { complaint: wrongAnswer },
    });
    await markResponseEnteredInError(patientId, wrong);
    const second = await submitResponse(form, {
      patientId,
      encounterId: secondEncounter,
      answers: { complaint: secondAnswer },
    });
    await stubWindowPrint(page, { canShare: false });
    const printAll = `Print all ${form.title} responses`;

    await test.step("inside an encounter, only that encounter's valid responses print", async () => {
      await page.goto(
        `${patientPath(patientId)}/encounter/${secondEncounter}/responses`,
      );
      const menu = await openResponseActions(responseCard(page, second));
      await menu.getByRole("menuitem", { name: printAll }).click();
      await expect(page).toHaveURL(
        new RegExp(
          `/encounter/${secondEncounter}/questionnaire/${form.id}/responses/print$`,
        ),
      );
      const text = await printedText(page);
      expect(text).toContain(form.title);
      expect(text).toContain(`Chief complaint ${secondAnswer}`);
      expect(text).not.toContain(firstAnswer);
      expect(text).not.toContain(wrongAnswer);
      expect(occurrences(text, "Created By:")).toBe(1);
    });

    await test.step("from the clinical history, every encounter's valid responses print, newest first", async () => {
      await page.goto(`${patientPath(patientId)}/history/responses`);
      const menu = await openResponseActions(responseCard(page, second));
      await menu.getByRole("menuitem", { name: printAll }).click();
      await expect(page).toHaveURL(
        new RegExp(
          `/facility/${facilityId}/patient/${patientId}/questionnaire/${form.id}/responses/print$`,
        ),
      );
      const text = await printedText(page);
      expect(text).toContain(`Chief complaint ${secondAnswer}`);
      expect(text).toContain(`Chief complaint ${firstAnswer}`);
      expect(text.indexOf(secondAnswer)).toBeLessThan(
        text.indexOf(firstAnswer),
      );
      expect(text).not.toContain(wrongAnswer);
      expect(occurrences(text, "Created By:")).toBe(2);
    });
  });

  test("Print all of a patient form on Updates leaves out its entered-in-error response", async ({
    page,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const facilityId = getFacilityId();
    const { patientId } = await createQuestionnaireEncounter(facilityId);
    const form = await createResponseForm({
      title: `Print patient ${stamp}`,
      subjectType: "patient",
    });
    const validAnswer = `Lives alone ${stamp}`;
    const wrongAnswer = `Wrong entry ${stamp}`;
    const wrong = await submitResponse(form, {
      patientId,
      answers: { complaint: wrongAnswer },
    });
    await markResponseEnteredInError(patientId, wrong);
    await submitResponse(form, {
      patientId,
      answers: { complaint: validAnswer },
    });
    await stubWindowPrint(page, { canShare: false });

    await test.step("Print all from the valid response on Updates", async () => {
      await page.goto(`${patientPath(patientId)}/updates`);
      const validCard = updatesCard(page, form.title).filter({
        hasText: validAnswer,
      });
      const menu = await openResponseActions(validCard);
      await menu
        .getByRole("menuitem", { name: `Print all ${form.title} responses` })
        .click();
      await expect(page).toHaveURL(
        new RegExp(
          `/facility/${facilityId}/patient/${patientId}/questionnaire/${form.id}/responses/print$`,
        ),
      );
    });

    await test.step("The PDF has only the valid response", async () => {
      const text = await printedText(page);
      expect(text).toContain(form.title);
      expect(text).toContain(`Chief complaint ${validAnswer}`);
      expect(text).not.toContain(wrongAnswer);
      expect(occurrences(text, "Created By:")).toBe(1);
    });
  });

  test("the print page of an entered-in-error response prints none of its answers", async ({
    page,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(getFacilityId());
    const form = await createResponseForm({ title: `Print error ${stamp}` });
    const wrongAnswer = `Wrong entry ${stamp}`;
    const wrong = await submitResponse(form, {
      patientId,
      encounterId,
      answers: { complaint: wrongAnswer, pain: 9 },
    });
    await markResponseEnteredInError(patientId, wrong);
    await stubWindowPrint(page, { canShare: false });

    // The response has no actions menu, so its print page is reachable only
    // by URL: from the encounter, and from the clinical history.
    for (const [where, printUrl] of [
      [
        "the encounter",
        `${patientPath(patientId)}/encounter/${encounterId}/questionnaire_response/${wrong}/print`,
      ],
      [
        "the clinical history",
        `${patientPath(patientId)}/questionnaire_response/${wrong}/print`,
      ],
    ] as const) {
      await test.step(`From ${where}, the PDF has no answers and no Created By`, async () => {
        await page.goto(printUrl);
        const text = await printedText(page);
        expect(text).not.toContain(wrongAnswer);
        expect(text).not.toContain("Pain score");
        expect(occurrences(text, "Created By:")).toBe(0);
      });
    }
  });

  test.describe("on a touch device", () => {
    test.use({ hasTouch: true });

    test("the print page offers Share, which shares the PDF", async ({
      page,
    }) => {
      const stamp = faker.string.alphanumeric(8);
      const { patientId, encounterId } =
        await createQuestionnaireEncounter(getFacilityId());
      const form = await createResponseForm({ title: `Share ${stamp}` });
      const responseId = await submitResponse(form, {
        patientId,
        encounterId,
        answers: { complaint: `Shared answer ${stamp}` },
      });
      await stubWindowPrint(page);

      await test.step("Open the response's print page", async () => {
        await page.goto(
          `${patientPath(patientId)}/encounter/${encounterId}/questionnaire_response/${responseId}/print`,
        );
      });

      const share = page.getByRole("button", { name: /^Share/ });

      await test.step("The page offers Share instead of Print", async () => {
        await expect(share).toBeEnabled();
        await expect(page.getByRole("button", { name: /^Print/ })).toHaveCount(
          0,
        );
      });

      await test.step("Share shares the PDF", async () => {
        await share.click();

        await expect.poll(() => shareCalls(page)).toHaveLength(1);
        const [call] = await shareCalls(page);
        expect(call.files).toEqual([
          expect.objectContaining({
            name: "Questionnaire Response Logs.pdf",
            type: "application/pdf",
          }),
        ]);
        const text = (await readSharedPdfPages(page)).join(" ");
        expect(text).toContain(`Chief complaint Shared answer ${stamp}`);
      });
    });
  });
});
