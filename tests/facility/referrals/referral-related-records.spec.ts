import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { adminApiHeaders, apiBaseUrl } from "tests/helper/questionnaireV2";
import {
  createReferralAvailabilityFixture,
  sendReferral,
} from "tests/helper/referrals";
import { createRoleUser, newSignedInPage } from "tests/helper/roleUser";
import { expectAndDismissToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

test("a doctor shares another referral and a patient file with a referral", async ({
  browser,
  request,
}) => {
  const facilityId = getFacilityId();
  const { patientId, encounterId } =
    await createQuestionnaireEncounter(facilityId);
  const availability = await createReferralAvailabilityFixture(request, {
    patientId,
    encounterId,
  });
  const current = await sendReferral(request, availability, {
    title: `Cardiology review ${availability.suffix}`,
  });
  const other = await sendReferral(request, availability, {
    title: `Nephrology review ${availability.suffix}`,
  });
  const fileName = `Discharge summary ${faker.string.alphanumeric(8)}`;
  const file = await request.post(`${apiBaseUrl()}/api/v1/files/`, {
    headers: adminApiHeaders(),
    data: {
      original_name: "discharge-summary.pdf",
      name: fileName,
      file_type: "patient",
      file_category: "unspecified",
      associating_id: patientId,
      mime_type: "application/pdf",
    },
  });
  expect(file.ok(), await file.text()).toBeTruthy();
  const completed = await request.post(
    `${apiBaseUrl()}/api/v1/files/${(await file.json()).id}/mark_upload_completed/`,
    { headers: adminApiHeaders() },
  );
  expect(completed.ok(), await completed.text()).toBeTruthy();
  const doctor = await createRoleUser({ role: "Doctor" });
  const { context, page } = await newSignedInPage(browser, doctor);
  const records = page
    .getByRole("region", { name: "Referral request", exact: true })
    .getByRole("region", { name: "Shared records", exact: true });
  const picker = page.getByRole("dialog", { name: "Add record", exact: true });
  const openPicker = async (recordType: string) => {
    await records
      .getByRole("button", { name: "Add record", exact: true })
      .click();
    await picker
      .getByRole("combobox", { name: "Record type", exact: true })
      .click();
    await page.getByRole("option", { name: recordType, exact: true }).click();
  };
  const addSelected = async (name: string) => {
    await picker
      .getByRole("button", { name: `Select ${name}`, exact: true })
      .click();
    await picker
      .getByRole("button", { name: "Add record", exact: true })
      .click();
    await expect(picker).toBeHidden();
    await expectAndDismissToast(page, "Record shared with referral");
  };
  try {
    await page.goto(current.path);
    await expect(
      page.getByRole("heading", { name: current.title, level: 1 }),
    ).toBeVisible();

    await test.step("Related referral offers the patient's other referral, not this one", async () => {
      await openPicker("Related referral");
      await expect(
        picker.getByRole("button", {
          name: `Select ${other.title}`,
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        picker.getByRole("button", {
          name: `Select ${current.title}`,
          exact: true,
        }),
      ).toHaveCount(0);
      await addSelected(other.title);
    });

    await test.step("It shows under Related referrals", async () => {
      await expect(
        records.getByRole("heading", { name: /^Related referrals\b/ }),
      ).toBeVisible();
      await expect(
        records.getByRole("region", { name: other.title, exact: true }),
      ).toBeVisible();
    });

    await test.step("A file of the patient record is shared", async () => {
      await openPicker("File");
      await picker
        .getByRole("combobox", { name: "Files from", exact: true })
        .click();
      await page
        .getByRole("option", { name: "Patient record", exact: true })
        .click();
      await addSelected(fileName);
      await expect(
        records.getByRole("heading", { name: /^Attached files\b/ }),
      ).toBeVisible();
      await expect(
        records.getByRole("region", { name: fileName, exact: true }),
      ).toBeVisible();
    });

    await test.step("Both stay shared after a reload", async () => {
      await page.reload();
      for (const name of [other.title, fileName]) {
        await expect(
          records.getByRole("region", { name, exact: true }),
        ).toBeVisible();
      }
      const shared = await request.get(
        `${apiBaseUrl()}/api/v1/referral/${current.referralId}/resources/`,
        { headers: adminApiHeaders() },
      );
      expect(shared.ok()).toBeTruthy();
      const { results } = (await shared.json()) as {
        results: { resource_type: string }[];
      };
      expect(results.map((item) => item.resource_type).sort()).toEqual([
        "file_upload",
        "referral",
      ]);
    });
  } finally {
    await context.close();
  }
});
