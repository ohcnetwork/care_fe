import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import { createTestEncounter } from "tests/helper/encounter";
import {
  addressInput,
  deathTimeInput,
  deceasedCheckbox,
  updateButton,
} from "tests/helper/patientForm";
import { createSeededPatient, getPatient } from "tests/helper/patientSeed";
import { submitAndExpectSuccess } from "tests/helper/questionnaire";
import {
  createQuestionnaireViaApi,
  questionBlock,
  type QuestionDefinition,
} from "tests/helper/questionnaireV2";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

const deceasedBanner = (page: Page) => page.getByText(/^Passed away on /);
const deceasedBadge = (page: Page) =>
  page.getByText("Deceased", { exact: true });

async function openProfile(page: Page, facilityId: string, patientId: string) {
  await page.goto(`/facility/${facilityId}/patient/${patientId}/demography`);
  await expect(
    page.getByRole("heading", { name: "General Info" }),
  ).toBeVisible();
}

async function openUpdateForm(page: Page) {
  await page
    .locator("#general-info")
    .getByRole("button", { name: "Edit" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Update Patient Details" }),
  ).toBeVisible();
}

test.describe("Mark a patient as deceased", () => {
  let facilityId: string;

  test.beforeEach(() => {
    facilityId = getFacilityId();
  });

  test("marks the patient deceased from the update form", async ({ page }) => {
    const patient = await createSeededPatient();
    await createTestEncounter(facilityId, patient.id);

    await openProfile(page, facilityId, patient.id);
    await expect(deceasedBanner(page)).toHaveCount(0);
    await openUpdateForm(page);

    await test.step("Tick Mark as deceased", async () => {
      await expect(page.getByText("Deceased Status")).toBeVisible();
      await expect(
        page.getByText(
          "Use only if the patient has passed away before registration.",
        ),
      ).toBeVisible();
      await expect(deceasedCheckbox(page)).not.toBeChecked();
      await expect(deathTimeInput(page)).toHaveCount(0);
      await deceasedCheckbox(page).check();
      await expect(page.getByText("Date and Time of Death")).toBeVisible();
    });

    await test.step("Enter the time of death and save", async () => {
      // The input takes the browser's local time; the banner shows it back.
      await deathTimeInput(page).fill("2024-03-05T14:30");
      await updateButton(page).click();
      await expectToast(page, "Patient Updated Successfully");
      await expect(page).toHaveURL(/\/demography$/);
    });

    await test.step("The profile shows the deceased banner", async () => {
      await expect(deceasedBadge(page)).toBeVisible();
      await expect(deceasedBanner(page)).toHaveText(
        "Passed away on March 05, 2024, at 02:30 PM",
      );
      await page.reload();
      await expect(deceasedBanner(page)).toHaveText(
        "Passed away on March 05, 2024, at 02:30 PM",
      );
    });

    await test.step("The form opens with Mark as deceased ticked", async () => {
      await openUpdateForm(page);
      await expect(deceasedCheckbox(page)).toBeChecked();
      await expect(deathTimeInput(page)).toHaveValue("2024-03-05T14:30");
    });
  });

  test("refuses a time of death before the date of birth", async ({ page }) => {
    // Born on 1990-01-15.
    const patient = await createSeededPatient();
    await createTestEncounter(facilityId, patient.id);

    await test.step("Submit a time of death before the date of birth", async () => {
      await openProfile(page, facilityId, patient.id);
      await openUpdateForm(page);
      await deceasedCheckbox(page).check();
      await deathTimeInput(page).fill("1989-12-31T10:00");
      await updateButton(page).click();
    });

    await test.step("The form shows the error and nothing is saved", async () => {
      await expect(
        page.getByText("Death date must be after date of birth"),
      ).toBeVisible();
      await expect(page).toHaveURL(/\/update\?/);
      await expect(page.getByText("Patient Updated Successfully")).toHaveCount(
        0,
      );
      expect((await getPatient(patient.id)).deceased_datetime).toBeNull();
    });
  });

  test("unticking Mark as deceased and saving keeps the patient deceased", async ({
    page,
  }) => {
    const patient = await createSeededPatient({
      deceasedDatetime: "2024-03-05T09:00:00Z",
    });
    await createTestEncounter(facilityId, patient.id);

    await openProfile(page, facilityId, patient.id);
    await expect(deceasedBanner(page)).toBeVisible();
    await openUpdateForm(page);

    await test.step("Untick the box and save another change", async () => {
      await expect(deceasedCheckbox(page)).toBeChecked();
      await deceasedCheckbox(page).uncheck();
      await expect(deathTimeInput(page)).toHaveCount(0);
      await addressInput(page).fill(
        faker.location.streetAddress({ useFullAddress: true }),
      );
      await updateButton(page).click();
      await expectToast(page, "Patient Updated Successfully");
    });

    await test.step("The patient stays deceased", async () => {
      await expect(page).toHaveURL(/\/demography$/);
      await page.reload();
      await expect(deceasedBadge(page)).toBeVisible();
      await expect(deceasedBanner(page)).toBeVisible();
      expect((await getPatient(patient.id)).deceased_datetime).not.toBeNull();
      await openUpdateForm(page);
      await expect(deceasedCheckbox(page)).toBeChecked();
    });
  });

  test("records the death with an encounter form's Time of Death question", async ({
    page,
  }) => {
    const questionText = `Time of death ${faker.string.alphanumeric(6)}`;
    const questionnaire = await createQuestionnaireViaApi({
      title: `E2E Death Form ${faker.string.alphanumeric(8)}`,
      slug: `e2e-death-${faker.string.alphanumeric(10).toLowerCase()}`,
      status: "active",
      subjectType: "encounter",
      questions: [
        {
          id: crypto.randomUUID(),
          link_id: "1",
          text: questionText,
          type: "structured",
          structured_type: "time_of_death",
          required: true,
        } as QuestionDefinition,
      ],
    });
    const patient = await createSeededPatient();
    const encounterId = await createTestEncounter(facilityId, patient.id);

    await page.goto(
      `/facility/${facilityId}/patient/${patient.id}/encounter/${encounterId}/questionnaire/${questionnaire.id}`,
    );
    const block = questionBlock(page, questionText);
    await expect(block).toBeVisible();

    await test.step("The question is required", async () => {
      await page
        .getByRole("button", { name: "Save Changes", exact: true })
        .click();
      await expect(block.getByText("This field is required")).toBeVisible();
    });

    await test.step("Enter the time of death and save the form", async () => {
      await block
        .locator('input[type="datetime-local"]')
        .fill("2024-03-05T14:30");
      await submitAndExpectSuccess(page);
    });

    await test.step("The profile shows the patient as deceased", async () => {
      await openProfile(page, facilityId, patient.id);
      await expect(deceasedBadge(page)).toBeVisible();
      await expect(deceasedBanner(page)).toHaveText(
        "Passed away on March 05, 2024, at 02:30 PM",
      );
    });
  });
});
