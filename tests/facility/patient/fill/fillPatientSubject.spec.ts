import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import { createTestEncounter } from "tests/helper/encounter";
import { listObservations, VITAL_CODES } from "tests/helper/observations";
import { createTestPatient } from "tests/helper/patient";
import {
  createQuestionnaireViaApi,
  questionBlock,
  stringQuestion,
  type QuestionDefinition,
} from "tests/helper/questionnaireV2";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";
import { getPatientId } from "tests/support/patientId";

test.use({ storageState: "tests/.auth/user.json" });

/**
 * The patient-subject fill mount. Every other `FillSubject` variant is
 * pinned by a spec — encounter by the fill/ suite and the migrated clinical
 * flows, location and device by their own submit_resource specs — while
 * this one shipped as a full rewrite of a deleted component with no
 * coverage at all, and it is the only subject that submits through
 * `/submit/` WITHOUT an encounter.
 *
 * The questionnaire is built here rather than taken from a fixture: the
 * backend E2E fixture set has no patient-subject questionnaire, and
 * `subject_type: "patient"` is only offered in the INSTANCE scope
 * (`SUBJECT_TYPES_FOR_CONTEXT`), so it has to come from `/admin`.
 */
test.describe("Patient-subject questionnaire fill", () => {
  test("fills and submits against the patient, with no encounter in the body", async ({
    page,
  }) => {
    test.slow();
    const facilityId = getFacilityId();
    const patientId = getPatientId();
    // The auto-slug truncates at 25 chars, so the unique part must sit
    // INSIDE that window — `QV2 Patient Subject ${Date.now()}` sheared to
    // "qv2-patient-subject-17857" and collided with the record a previous
    // run left in the DB snapshot (the backend 500s on a duplicate slug).
    const title = `QV2 PtSubj ${faker.string.alphanumeric(10)}`;
    const questionTitle = `Note ${faker.string.alphanumeric(6)}`;
    const answer = `Pt-${faker.string.alphanumeric(10)}`;

    let questionnaireId = "";

    await test.step("author a patient-subject questionnaire with one question", async () => {
      await page.goto("/admin/questionnaires/new");
      await page
        .getByRole("textbox", { name: "Title" })
        .pressSequentially(title);
      await page
        .getByRole("radiogroup", { name: "Subject Type" })
        .getByRole("radio", { name: "Patient", exact: true })
        .click();
      // The form defaults to Draft, and only active questionnaires accept
      // submissions.
      await page
        .getByRole("radiogroup", { name: "Status" })
        .getByRole("radio", { name: "Active", exact: true })
        .click();
      await page.getByRole("button", { name: "Save Questionnaire" }).click();
      await expectToast(page, "Questionnaire created successfully");
      await page.waitForURL(/\/admin\/questionnaires\/[0-9a-f-]+$/);
      questionnaireId = page.url().split("/").pop() as string;

      await page.getByRole("link", { name: "Edit Questions" }).click();
      await page.waitForURL(/\/edit$/);
      await page.getByRole("button", { name: "Add First Question" }).click();
      await page
        .getByRole("textbox", { name: "Question Title" })
        .pressSequentially(questionTitle);
      await page.getByRole("button", { name: "Save Changes" }).click();
      await expectToast(page, "Questionnaire updated successfully");
    });

    await test.step("the patient mount renders the canvas without the encounter chrome", async () => {
      await page.goto(
        `/facility/${facilityId}/patient/${patientId}/questionnaire/${questionnaireId}`,
      );
      await expect(questionBlock(page, questionTitle)).toBeVisible();
      // A patient IS in scope, so the clinical-history tab is there — what
      // must not be is anything encounter-shaped.
      await expect(
        page.getByRole("tab", { name: "Patient Clinical History" }),
      ).toBeVisible();
      expect(page.url()).not.toContain("/encounter/");
    });

    await test.step("submitting records against the patient and exits to their updates", async () => {
      await questionBlock(page, questionTitle)
        .getByRole("textbox")
        .fill(answer);

      const batchRequest = page.waitForRequest(
        (request) =>
          request.url().includes("/api/v1/batch_requests/") &&
          request.method() === "POST",
      );
      await page.getByRole("button", { name: "Save Changes" }).click();

      const body = JSON.parse((await batchRequest).postData() ?? "{}") as {
        requests: {
          url: string;
          body: { resource_id: string; patient: string; encounter?: string };
        }[];
      };
      expect(body.requests).toHaveLength(1);
      expect(body.requests[0].url).toContain(
        `/api/v1/questionnaire/${questionnaireId}/submit/`,
      );
      // resource_id is the PATIENT here (it is the encounter on an
      // encounter fill), and there is no encounter to record against.
      expect(body.requests[0].body.resource_id).toBe(patientId);
      expect(body.requests[0].body.patient).toBe(patientId);
      expect(body.requests[0].body.encounter).toBeUndefined();

      await expectToast(page, "Questionnaire submitted successfully");
      await page.waitForURL(
        `**/facility/${facilityId}/patient/${patientId}/updates`,
      );
    });
  });

  test("records no observations for a patient-subject response", async ({
    page,
  }) => {
    const facilityId = getFacilityId();
    // A patient of its own, with an open encounter the answer could wrongly
    // be filed against.
    const patientId = await createTestPatient("Patient Subject");
    await createTestEncounter(facilityId, patientId);
    const question = {
      ...stringQuestion("Resting heart rate"),
      type: "integer",
      code: VITAL_CODES.heartRate,
    } as QuestionDefinition;
    const suffix = faker.string.alphanumeric(10).toLowerCase();
    const questionnaire = await createQuestionnaireViaApi({
      title: `QV2 PtObs ${suffix}`,
      slug: `qv2-ptobs-${suffix}`,
      status: "active",
      subjectType: "patient",
      questions: [question],
    });

    await test.step("Save a coded answer about the patient", async () => {
      await page.goto(
        `/facility/${facilityId}/patient/${patientId}/questionnaire/${questionnaire.id}`,
      );
      await questionBlock(page, "Resting heart rate")
        .getByRole("spinbutton")
        .fill("67");
      await page.getByRole("button", { name: "Save Changes" }).click();
      await expectToast(page, "Questionnaire submitted successfully");
      await page.waitForURL(
        `**/facility/${facilityId}/patient/${patientId}/updates`,
      );
    });

    await test.step("The response is saved and shows on the patient's Updates", async () => {
      const response = page
        .locator('[data-slot="card"]')
        .filter({ hasText: questionnaire.title });
      await expect(response).toBeVisible();
      await expect(response).toContainText("Resting heart rate");
      await expect(response).toContainText("67");
    });

    await test.step("The coded answer recorded no observation", async () => {
      expect(await listObservations(patientId)).toEqual([]);
    });
  });
});
