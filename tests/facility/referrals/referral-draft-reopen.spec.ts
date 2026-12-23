import { expect, test, type Page } from "@playwright/test";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import {
  addReferralFormResponse,
  createReferralFixture,
  setReferralStatus,
} from "tests/helper/referrals";
import {
  createRoleUser,
  newSignedInPage,
  type RoleUser,
} from "tests/helper/roleUser";
import { expectAndDismissToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import {
  encounterReferralsUrl,
  expectCurrentStep,
  openReferralActions,
  referralProgress,
  referralRow,
  referralStatusBadge,
  responsesSection,
} from "./referralUi";

test.use({ storageState: "tests/.auth/user.json" });

/** Picks a status action in Referral actions and confirms it. */
async function confirmStatusAction(
  page: Page,
  action: string,
  statusLabel: string,
) {
  const menu = await openReferralActions(page);
  await menu.getByRole("menuitem", { name: action, exact: true }).click();
  const confirmation = page.getByRole("alertdialog", {
    name: action,
    exact: true,
  });
  await expect(confirmation).toContainText(
    `Change this referral to ${statusLabel}?`,
  );
  await confirmation.getByRole("button", { name: action, exact: true }).click();
  await expect(confirmation).toBeHidden();
  await expectAndDismissToast(page, "Referral updated");
}

test.describe("A doctor moves a referral back to draft or reopens it", () => {
  let doctor: RoleUser;

  test.beforeAll(async () => {
    doctor = await createRoleUser({ role: "Doctor" });
  });

  test("marks a pending referral as draft", async ({ browser, request }) => {
    const facilityId = getFacilityId();
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId);
    const referral = await createReferralFixture(request, {
      patientId,
      encounterId,
    });
    const { context, page } = await newSignedInPage(browser, doctor);
    try {
      await page.goto(referral.path);
      await expectCurrentStep(page, "Pending");
      await expect(
        page.getByRole("button", { name: "Start referral", exact: true }),
      ).toBeVisible();

      await confirmStatusAction(page, "Mark as draft", "Draft");

      await test.step("The page shows Draft without the progress line or Start referral", async () => {
        await expect(referralStatusBadge(page, "Draft")).toBeVisible();
        await expect(referralProgress(page)).toHaveCount(0);
        await expect(
          page.getByRole("button", { name: "Start referral", exact: true }),
        ).toHaveCount(0);
        await page.reload();
        await expect(referralStatusBadge(page, "Draft")).toBeVisible();
        await expect(referralProgress(page)).toHaveCount(0);
      });

      await test.step("The encounter's referral list shows Draft", async () => {
        await page.goto(
          encounterReferralsUrl(facilityId, patientId, encounterId),
        );
        await expect(referralRow(page, referral.title)).toContainText("Draft");
      });
    } finally {
      await context.close();
    }
  });

  test("reopens a completed referral, which can be completed again from a response", async ({
    browser,
    request,
  }) => {
    const referral = await createReferralFixture(request);
    await addReferralFormResponse(
      request,
      referral.referralId,
      referral.responseForms[0],
      `Reviewed and discharged ${referral.suffix}`,
    );
    await setReferralStatus(request, referral.referralId, "completed");
    const { context, page } = await newSignedInPage(browser, doctor);
    const saveAndComplete = page.getByRole("button", {
      name: "Save response and complete",
      exact: true,
    });
    try {
      await test.step("A completed referral takes a response but can't be completed from it", async () => {
        await page.goto(referral.path);
        await expectCurrentStep(page, "Completed");
        await expect(
          responsesSection(page).getByText("This referral is completed.", {
            exact: true,
          }),
        ).toBeVisible();
        // A user who can write the referral may still add a response.
        await responsesSection(page)
          .getByRole("link", { name: "Add response", exact: true })
          .click();
        await expect(page).toHaveURL(
          (url) => url.pathname === `${referral.path}/respond`,
        );
        await expect(
          page.getByRole("button", { name: "Save response", exact: true }),
        ).toBeEnabled();
        await expect(saveAndComplete).toHaveCount(0);
        await page.goto(referral.path);
        await expectCurrentStep(page, "Completed");
      });

      await confirmStatusAction(page, "Reopen referral", "In progress");

      await test.step("It is in progress again", async () => {
        await expectCurrentStep(page, "In progress");
        await page.reload();
        await expectCurrentStep(page, "In progress");
      });

      await test.step("Add response offers Save response and complete again", async () => {
        await responsesSection(page)
          .getByRole("link", { name: "Add response", exact: true })
          .click();
        await expect(page).toHaveURL(
          (url) => url.pathname === `${referral.path}/respond`,
        );
        await expect(saveAndComplete).toBeVisible();
        await expect(
          page.getByRole("button", { name: "Save response", exact: true }),
        ).toBeVisible();
      });
    } finally {
      await context.close();
    }
  });
});
