import { faker } from "@faker-js/faker";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { createDepartment, createFacility } from "tests/helper/facilitySeed";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { adminApiHeaders, apiBaseUrl } from "tests/helper/questionnaireV2";
import { createReferralFixture } from "tests/helper/referrals";
import {
  apiLogin,
  createRoleUser,
  newSignedInPage,
} from "tests/helper/roleUser";
import { expectAndDismissToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import {
  expectCurrentStep,
  openReferralActions,
  referralRow,
  referralStatusBadge,
} from "./referralUi";

test.use({ storageState: "tests/.auth/user.json" });

/** The patient's name, as the referral page would show it. */
async function patientName(request: APIRequestContext, patientId: string) {
  const response = await request.get(
    `${apiBaseUrl()}/api/v1/patient/${patientId}/`,
    { headers: adminApiHeaders() },
  );
  expect(response.ok(), await response.text()).toBeTruthy();
  return ((await response.json()) as { name: string }).name;
}

/**
 * A Doctor of the fixture facility (Facility 1) sends a referral from their
 * patient's encounter to a department of a new Facility 2, where another
 * Doctor works in that department.
 */
async function crossFacilityReferral(request: APIRequestContext) {
  const sendingFacilityId = getFacilityId();
  const sender = await createRoleUser({ role: "Doctor" });
  const receivingFacility = await createFacility(request, {
    name: `Receiving hospital ${faker.string.alphanumeric(8)}`,
  });
  const department = await createDepartment(request, receivingFacility.id, {
    name: `Cardiology ${faker.string.alphanumeric(8)}`,
  });
  const receiver = await createRoleUser({
    role: "Doctor",
    facilityId: receivingFacility.id,
    facilityOrganizationId: department.id,
  });
  const { patientId, encounterId } =
    await createQuestionnaireEncounter(sendingFacilityId);
  const referral = await createReferralFixture(request, {
    facilityId: sendingFacilityId,
    patientId,
    encounterId,
    destinationFacilityId: receivingFacility.id,
    destinationDepartmentId: department.id,
    createHeaders: (await apiLogin(sender)).headers,
  });
  return { sender, receiver, receivingFacility, department, referral };
}

test.describe("Cross-facility referral access", () => {
  test("the sending doctor gets no visit actions but can cancel, and the receiving doctor sees Cancelled", async ({
    browser,
    request,
  }) => {
    const { sender, receiver, referral } = await crossFacilityReferral(request);
    const senderSession = await newSignedInPage(browser, sender);
    const receiverSession = await newSignedInPage(browser, receiver);
    try {
      const page = senderSession.page;

      await test.step("The sender sees the pending referral without visit actions", async () => {
        await page.goto(referral.path);
        await expect(
          page.getByRole("heading", { name: referral.title, level: 1 }),
        ).toBeVisible();
        await expectCurrentStep(page, "Pending");
        await expect(
          page.getByRole("region", {
            name: "Appointment and visit",
            exact: true,
          }),
        ).toHaveCount(0);
        await expect(
          page.getByRole("link", { name: "Book appointment", exact: true }),
        ).toHaveCount(0);
        await expect(
          page.getByRole("button", {
            name: "Start Consultation",
            exact: true,
          }),
        ).toHaveCount(0);
      });

      await test.step("The receiving doctor sees it as Pending", async () => {
        await receiverSession.page.goto(referral.path);
        await expect(
          receiverSession.page.getByRole("heading", {
            name: referral.title,
            level: 1,
          }),
        ).toBeVisible();
        await expectCurrentStep(receiverSession.page, "Pending");
      });

      await test.step("The sender cancels the referral", async () => {
        const menu = await openReferralActions(page);
        await menu
          .getByRole("menuitem", { name: "Cancel referral", exact: true })
          .click();
        const confirmation = page.getByRole("alertdialog", {
          name: "Cancel referral",
          exact: true,
        });
        await expect(confirmation).toContainText(
          "Change this referral to Cancelled?",
        );
        await confirmation
          .getByRole("button", { name: "Cancel referral", exact: true })
          .click();
        await expect(confirmation).toBeHidden();
        await expectAndDismissToast(page, "Referral updated");
        await expect(referralStatusBadge(page, "Cancelled")).toBeVisible();
      });

      await test.step("The receiving doctor now sees Cancelled", async () => {
        await receiverSession.page.reload();
        await expect(
          referralStatusBadge(receiverSession.page, "Cancelled"),
        ).toBeVisible();
        await expect(
          receiverSession.page.getByRole("list", {
            name: "Referral progress",
            exact: true,
          }),
        ).toBeHidden();
      });
    } finally {
      await senderSession.context.close();
      await receiverSession.context.close();
    }
  });

  test("a doctor of a third facility cannot read the referral or find it in their list", async ({
    browser,
    request,
  }) => {
    const { referral } = await crossFacilityReferral(request);
    const name = await patientName(request, referral.patientId);
    const thirdFacility = await createFacility(request, {
      name: `Unrelated hospital ${faker.string.alphanumeric(8)}`,
    });
    const outsider = await createRoleUser({
      role: "Doctor",
      facilityId: thirdFacility.id,
    });
    const { context, page } = await newSignedInPage(browser, outsider);
    const restrictedOrMissing = page
      .getByText(/^(Referral details are restricted|Referral not found)$/)
      .first();
    const expectNothingDisclosed = async () => {
      await expect(restrictedOrMissing).toBeVisible();
      await expect(page.getByText(referral.title)).toHaveCount(0);
      await expect(page.getByText(name)).toHaveCount(0);
      await expect(
        page.getByText("Specialist assessment requested"),
      ).toHaveCount(0);
      await expect(
        page.getByRole("region", { name: "Shared records" }),
      ).toHaveCount(0);
    };
    try {
      await test.step("The referral link shows no details", async () => {
        await page.goto(referral.path);
        await expectNothingDisclosed();
      });

      await test.step("The respond link shows no details", async () => {
        await page.goto(`${referral.path}/respond`);
        await expectNothingDisclosed();
        await expect(
          page.getByRole("button", { name: "Save response", exact: true }),
        ).toHaveCount(0);
      });

      await test.step("Their facility's referrals list does not include it", async () => {
        await page.goto(`/facility/${thirdFacility.id}/referrals`);
        await expect(
          page.getByText(
            "Showing referrals addressed directly to this facility. Select a department to view its referrals.",
            { exact: true },
          ),
        ).toBeVisible();
        await expect(
          page.getByText("No referrals found", { exact: true }),
        ).toBeVisible();
        await expect(referralRow(page, referral.title)).toHaveCount(0);
      });
    } finally {
      await context.close();
    }
  });
});
