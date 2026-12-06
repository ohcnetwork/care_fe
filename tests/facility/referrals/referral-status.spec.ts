import { expect, test, type Page } from "@playwright/test";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import {
  addReferralFormResponse,
  createReferralAvailabilityFixture,
  createReferralFixture,
  sendReferral,
} from "tests/helper/referrals";
import { expectAndDismissToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import {
  applyReferralFilter,
  encounterReferralsUrl,
  expectCurrentStep,
  openReferralActions,
  referralProgress,
  referralRow,
  referralStatusBadge,
  responsesSection,
} from "./referralUi";

test.use({ storageState: "tests/.auth/user.json" });

/** Picks a status from Referral actions and confirms it in its dialog. */
async function changeStatus(
  page: Page,
  action: string,
  statusLabel: string,
  previous: string,
) {
  const menu = await openReferralActions(page);
  // The menu offers every status except the current one.
  await expect(menu.getByRole("menuitem", { name: previous })).toHaveCount(0);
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

test.describe("Change a referral's status", () => {
  test("walks a referral through reject, reopen, cancel and pending", async ({
    page,
    request,
  }) => {
    const facilityId = getFacilityId();
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId);
    const fixture = await createReferralFixture(request, {
      patientId,
      encounterId,
    });
    await page.goto(fixture.path);
    await expect(
      page.getByRole("heading", { name: fixture.title, level: 1 }),
    ).toBeVisible();
    await expectCurrentStep(page, "Pending");

    await test.step("The menu lists Edit and every status except Pending", async () => {
      const menu = await openReferralActions(page);
      await expect(menu.getByRole("menuitem")).toHaveText([
        "Edit referral",
        "Mark as draft",
        "Start referral",
        "Complete referral",
        "Cancel referral",
        "Reject referral",
        "Copy link",
      ]);
      await expect(
        menu.getByText("Change status", { exact: true }),
      ).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(menu).toBeHidden();
    });

    await test.step("Rejecting hides the progress line and shows Rejected", async () => {
      await changeStatus(
        page,
        "Reject referral",
        "Rejected",
        "Mark as pending",
      );
      await expect(referralStatusBadge(page, "Rejected")).toBeVisible();
      await expect(referralProgress(page)).toBeHidden();
      // A rejected referral offers Reopen instead of Start, and no Reject.
      const menu = await openReferralActions(page);
      await expect(
        menu.getByRole("menuitem", { name: "Reopen referral", exact: true }),
      ).toBeVisible();
      await expect(
        menu.getByRole("menuitem", { name: "Start referral", exact: true }),
      ).toHaveCount(0);
      await expect(
        menu.getByRole("menuitem", { name: "Reject referral", exact: true }),
      ).toHaveCount(0);
      await page.keyboard.press("Escape");
      await page.goto(
        encounterReferralsUrl(facilityId, patientId, encounterId),
      );
      await expect(referralRow(page, fixture.title)).toContainText("Rejected");
      await page.goto(fixture.path);
    });

    await test.step("Reopening returns it to In progress", async () => {
      const menu = await openReferralActions(page);
      await menu
        .getByRole("menuitem", { name: "Reopen referral", exact: true })
        .click();
      const confirmation = page.getByRole("alertdialog", {
        name: "Reopen referral",
        exact: true,
      });
      await expect(confirmation).toContainText(
        "Change this referral to In progress?",
      );
      await confirmation
        .getByRole("button", { name: "Reopen referral", exact: true })
        .click();
      await expectAndDismissToast(page, "Referral updated");
      await expectCurrentStep(page, "In progress");
    });

    await test.step("Cancelling hides the progress line after a reload", async () => {
      await changeStatus(
        page,
        "Cancel referral",
        "Cancelled",
        "Start referral",
      );
      await page.reload();
      await expect(referralStatusBadge(page, "Cancelled")).toBeVisible();
      await expect(referralProgress(page)).toBeHidden();
    });

    await test.step("Marking as pending puts it back at the first step", async () => {
      await changeStatus(page, "Mark as pending", "Pending", "Cancel referral");
      await expectCurrentStep(page, "Pending");
      await expect(
        page.getByRole("button", { name: "Start referral", exact: true }),
      ).toBeVisible();
      await page.goto(
        encounterReferralsUrl(facilityId, patientId, encounterId),
      );
      await expect(referralRow(page, fixture.title)).toContainText("Pending");
    });
  });

  test("warns before completing a referral without a completed response", async ({
    page,
    request,
  }) => {
    const fixture = await createReferralFixture(request);
    await page.goto(fixture.path);
    const confirmation = page.getByRole("alertdialog", {
      name: "Complete referral",
      exact: true,
    });

    await test.step("Without a response the dialog asks to share the outcome first", async () => {
      const menu = await openReferralActions(page);
      await menu
        .getByRole("menuitem", { name: "Complete referral", exact: true })
        .click();
      await expect(confirmation).toContainText(
        "No completed response form has been recorded. Make sure the outcome has been shared with the referring team before completing this referral.",
      );
      await confirmation
        .getByRole("button", { name: "Cancel", exact: true })
        .click();
      await expect(confirmation).toBeHidden();
      await expectCurrentStep(page, "Pending");
    });

    await test.step("With a response the dialog confirms the consultation is finished", async () => {
      const answer = `Discharge with follow-up ${fixture.suffix}`;
      await addReferralFormResponse(
        request,
        fixture.referralId,
        fixture.responseForms[0],
        answer,
      );
      await page.reload();
      const menu = await openReferralActions(page);
      await menu
        .getByRole("menuitem", { name: "Complete referral", exact: true })
        .click();
      await expect(confirmation).toContainText(
        "Confirm that the consultation is finished and the response and any supporting records have been shared with the referring team.",
      );
      await confirmation
        .getByRole("button", { name: "Complete referral", exact: true })
        .click();
      await expectAndDismissToast(page, "Referral updated");
      await expectCurrentStep(page, "Completed");
      await expect(
        responsesSection(page).getByText("This referral is completed.", {
          exact: true,
        }),
      ).toBeVisible();
      await page.reload();
      await expectCurrentStep(page, "Completed");
      const afterMenu = await openReferralActions(page);
      await expect(
        afterMenu.getByRole("menuitem", {
          name: "Complete referral",
          exact: true,
        }),
      ).toHaveCount(0);
      await expect(
        afterMenu.getByRole("menuitem", {
          name: "Reopen referral",
          exact: true,
        }),
      ).toBeVisible();
    });
  });

  test("explains empty lists and copies the referral link", async ({
    page,
    request,
    context,
  }) => {
    const facilityId = getFacilityId();
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId);
    const listUrl = encounterReferralsUrl(facilityId, patientId, encounterId);
    const availability = await createReferralAvailabilityFixture(request, {
      patientId,
      encounterId,
    });

    await test.step("An encounter without referrals says none were created", async () => {
      await page.goto(listUrl);
      await expect(
        page.getByText("No referrals found", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText("Referrals will appear here once they are created.", {
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Clear filters", exact: true }),
      ).toHaveCount(0);
    });

    const referral = await sendReferral(request, availability);

    await test.step("A status with no match explains the filter and clears it", async () => {
      await page.reload();
      await expect(referralRow(page, referral.title)).toContainText("Pending");
      await applyReferralFilter(page, /^Status\b/, "Rejected");
      await expect(page).toHaveURL(
        (url) => url.searchParams.get("referralStatus") === "rejected",
      );
      await expect(
        page.getByText("No referrals found", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText(
          "No referrals match these filters. Try another status or clear the filters.",
          { exact: true },
        ),
      ).toBeVisible();
      await expect(referralRow(page, referral.title)).toHaveCount(0);
      await page
        .getByRole("button", { name: "Clear filters", exact: true })
        .click();
      await expect(page).toHaveURL(
        (url) => !url.searchParams.has("referralStatus"),
      );
      await expect(referralRow(page, referral.title)).toBeVisible();
    });

    await test.step("The referral page shows its letter code and details", async () => {
      await referralRow(page, referral.title)
        .getByRole("link", { name: referral.title, exact: true })
        .click();
      await expect(
        page.getByRole("heading", { name: referral.title, level: 1 }),
      ).toBeVisible();
      await expect(
        page
          .getByRole("article")
          .getByText(
            `Referral letter · ${referral.referralId.slice(0, 8).toUpperCase()}`,
            { exact: true },
          ),
      ).toBeVisible();
      await page.getByText("Referral details", { exact: true }).click();
      const details = page.getByRole("group").filter({
        has: page.getByText("Referral reference", { exact: true }),
      });
      await expect(details).toContainText("Created By");
      await expect(details).toContainText("Admin User");
      await expect(details).toContainText(referral.referralId);
    });

    await test.step("Copy link puts the referral's address on the clipboard", async () => {
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      const menu = await openReferralActions(page);
      await menu
        .getByRole("menuitem", { name: "Copy link", exact: true })
        .click();
      await expectAndDismissToast(page, "Copied to clipboard!");
      const origin = new URL(page.url()).origin;
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
        `${origin}${referral.path}`,
      );
    });
  });
});
