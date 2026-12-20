import { faker } from "@faker-js/faker";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { setEncounterStatus } from "tests/helper/encounter";
import { createDepartment } from "tests/helper/facilitySeed";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import {
  adminApiHeaders,
  apiBaseUrl,
  questionBlock,
} from "tests/helper/questionnaireV2";
import {
  createReferralAvailabilityFixture,
  createReferralForm,
  PRACTITIONER_ROLES,
  retireQuestionnaire,
  updateReferralAvailability,
} from "tests/helper/referrals";
import { createRoleUser } from "tests/helper/roleUser";
import { guardRoute } from "tests/helper/route";
import { expectAndDismissToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import {
  assignedTo,
  departmentReferralsUrl,
  encounterReferralsUrl,
  referralRow,
} from "./referralUi";

test.use({ storageState: "tests/.auth/user.json" });

const encounterUrl = (
  facilityId: string,
  patientId: string,
  encounterId: string,
) => `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}`;

function requestDialog(page: Page): Locator {
  return page.getByRole("dialog", { name: "Request form", exact: true });
}

/** Picks a department destination by name in the open request form. */
async function chooseDepartmentUnit(page: Page, name: string) {
  const dialog = requestDialog(page);
  await dialog.getByRole("combobox", { name: "Refer to", exact: true }).click();
  await page.getByRole("option", { name: "Departments", exact: true }).click();
  await dialog
    .getByRole("combobox", { name: "Referral unit", exact: true })
    .click();
  await page
    .getByRole("combobox", { name: "Search referral units", exact: true })
    .fill(name);
  await page.getByRole("option").filter({ hasText: name }).click();
}

// Stop route handlers before the page closes. "wait" would hang on a route a
// handler leaves unanswered on purpose, so errors after the test are ignored.
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test.describe("Send a referral", () => {
  test("sends to a destination with a default care team and shows it at both ends", async ({
    page,
    request,
  }) => {
    const facilityId = getFacilityId();
    const department = await createDepartment(request, facilityId, {
      name: `Endocrinology ${faker.string.alphanumeric(8)}`,
    });
    const lastName = faker.string.alpha(8);
    const member = await createRoleUser({
      role: "Doctor",
      facilityOrganizationId: department.id,
      firstName: "Teamlead",
      lastName,
    });
    const memberName = `Teamlead ${lastName}`;
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId);
    const availability = await createReferralAvailabilityFixture(request, {
      patientId,
      encounterId,
      destinationDepartmentId: department.id,
      careTeam: [{ userId: member.id, role: PRACTITIONER_ROLES.cardiologist }],
    });
    const title = `Thyroid review ${availability.suffix}`;
    const dialog = requestDialog(page);
    const review = dialog.getByRole("button", {
      name: "Review referral",
      exact: true,
    });

    await test.step("Fill the request form from the encounter's quick action", async () => {
      await page.goto(
        `${encounterUrl(facilityId, patientId, encounterId)}/updates`,
      );
      await page
        .getByRole("region", { name: "Quick Actions", exact: true })
        .getByRole("button", { name: "New Referral", exact: true })
        .click();
      await chooseDepartmentUnit(page, availability.availabilityName);
      const titleInput = dialog.getByRole("textbox", {
        name: "Referral title",
        exact: true,
      });
      // The title starts as the unit's name and is required.
      await expect(titleInput).toHaveValue(availability.availabilityName);
      await expect(titleInput).toHaveAttribute("maxlength", "255");
      await questionBlock(page, "Referral reason")
        .getByRole("textbox")
        .fill("Raised TSH on two readings");
      await titleInput.fill("");
      await expect(review).toBeDisabled();
      await titleInput.fill(title);
      await expect(review).toBeEnabled();
    });

    await test.step("Review and send shows Referral sent", async () => {
      await review.click();
      await expect(dialog).toContainText("Raised TSH on two readings");
      await dialog
        .getByRole("button", { name: "Send referral", exact: true })
        .click();
      await expect(dialog).toBeHidden();
      await expectAndDismissToast(page, "Referral sent");
      const widget = page.getByRole("region", {
        name: "Referrals",
        exact: true,
      });
      await expect(widget).toContainText("Pending");
      await widget.getByRole("link").filter({ hasText: title }).click();
      await expect(
        page.getByRole("heading", { name: title, level: 1 }),
      ).toBeVisible();
    });

    await test.step("The default care team is assigned to the new referral", async () => {
      const assignee = assignedTo(page).getByRole("listitem");
      await expect(assignee).toHaveCount(1);
      await expect(assignee).toContainText(memberName);
      await expect(assignee).toContainText("Cardiologist");
    });

    await test.step("The receiving department's list shows it as Pending", async () => {
      await page.goto(departmentReferralsUrl(facilityId, department.id));
      const row = referralRow(page, title);
      await expect(row).toContainText("Pending");
      await expect(row).toContainText(memberName);
      await expect(row).toContainText(availability.availabilityName);
    });
  });

  test("explains destinations that cannot receive the request form", async ({
    page,
    request,
  }) => {
    const facilityId = getFacilityId();
    const department = await createDepartment(request, facilityId, {
      name: `Rheumatology ${faker.string.alphanumeric(8)}`,
    });
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId);
    const retired = await createReferralAvailabilityFixture(request, {
      patientId,
      encounterId,
      destinationDepartmentId: department.id,
    });
    await retireQuestionnaire(request, retired.requestForms[0].id);
    const unsupported = await createReferralAvailabilityFixture(request, {
      patientId,
      encounterId,
      destinationDepartmentId: department.id,
    });
    const structuredForm = await createReferralForm(request, {
      title: `Allergy intake ${unsupported.suffix}`,
      label: "Allergies",
      questions: [
        {
          id: faker.string.uuid(),
          link_id: "allergies",
          text: "Allergies",
          type: "structured",
          structured_type: "allergy_intolerance",
        },
      ],
    });
    await updateReferralAvailability(request, unsupported.availabilityId, {
      questionnaires: [
        { questionnaire: structuredForm.id, questionnaire_type: "request" },
      ],
    });
    const dialog = requestDialog(page);
    const review = dialog.getByRole("button", {
      name: "Review referral",
      exact: true,
    });
    await page.goto(encounterReferralsUrl(facilityId, patientId, encounterId));
    await page
      .getByRole("button", { name: "New Referral", exact: true })
      .click();

    await test.step("A destination whose request form was retired", async () => {
      await chooseDepartmentUnit(page, retired.availabilityName);
      await expect(
        dialog.getByText(
          "This destination doesn't have an active request form. Choose another destination or ask its administrator to add one.",
          { exact: true },
        ),
      ).toBeVisible();
      await expect(review).toBeDisabled();
    });

    await test.step("A destination whose form has unsupported questions", async () => {
      await dialog
        .getByRole("button", { name: "Change destination", exact: true })
        .click();
      await dialog
        .getByRole("combobox", { name: "Referral unit", exact: true })
        .click();
      await page
        .getByRole("combobox", { name: "Search referral units", exact: true })
        .fill(unsupported.availabilityName);
      await page
        .getByRole("option")
        .filter({ hasText: unsupported.availabilityName })
        .click();
      await expect(
        dialog.getByText(
          "This form includes questions that aren't supported in referrals yet. Choose another form or ask its administrator to update it.",
          { exact: true },
        ),
      ).toBeVisible();
      await expect(review).toBeDisabled();
    });
  });

  test("a closed encounter hides the quick action but keeps New Referral on its Referrals tab", async ({
    page,
  }) => {
    const facilityId = getFacilityId();
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId);
    await setEncounterStatus(encounterId, "completed");
    await page.goto(
      `${encounterUrl(facilityId, patientId, encounterId)}/updates`,
    );
    await expect(
      page.getByRole("button", { name: "Status History: Completed" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "New Referral", exact: true }),
    ).toHaveCount(0);
    await page.goto(encounterReferralsUrl(facilityId, patientId, encounterId));
    await expect(
      page.getByText("No referrals found", { exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "New Referral", exact: true })
      .click();
    await expect(requestDialog(page)).toBeVisible();
    await expect(
      requestDialog(page).getByRole("combobox", {
        name: "Refer to",
        exact: true,
      }),
    ).toBeVisible();
  });

  test("warns instead of resending when the send result is unknown", async ({
    page,
    request,
  }) => {
    const facilityId = getFacilityId();
    const department = await createDepartment(request, facilityId, {
      name: `Neurology ${faker.string.alphanumeric(8)}`,
    });
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId);
    const availability = await createReferralAvailabilityFixture(request, {
      patientId,
      encounterId,
      destinationDepartmentId: department.id,
    });
    const title = `Seizure review ${availability.suffix}`;
    const dialog = requestDialog(page);
    await page.goto(encounterReferralsUrl(facilityId, patientId, encounterId));
    await page
      .getByRole("button", { name: "New Referral", exact: true })
      .click();
    await chooseDepartmentUnit(page, availability.availabilityName);
    await dialog
      .getByRole("textbox", { name: "Referral title", exact: true })
      .fill(title);
    await questionBlock(page, "Referral reason")
      .getByRole("textbox")
      .fill("New onset seizures");
    await dialog
      .getByRole("button", { name: "Review referral", exact: true })
      .click();

    let posts = 0;
    const isReferralCreate = (url: URL) => url.pathname === "/api/v1/referral/";
    await page.route(
      isReferralCreate,
      guardRoute(async (route) => {
        if (route.request().method() !== "POST") return route.continue();
        posts++;
        // The backend saves the referral; only its response is lost.
        const saved = await route.fetch();
        expect(saved.ok(), await saved.text()).toBeTruthy();
        await route.abort("failed");
      }),
    );
    await dialog
      .getByRole("button", { name: "Send referral", exact: true })
      .click();
    const alert = dialog.getByRole("alert");
    await expect(alert).toContainText(
      "The referral could not be sent. Review any reported errors and try again. Your answers are still here.",
    );
    await expect(alert).toContainText(
      "We could not confirm whether the referral was sent. Check the referral list before sending again to avoid creating a duplicate.",
    );
    await expect(dialog).toContainText("New onset seizures");
    expect(posts).toBe(1);
    await page.unroute(isReferralCreate);

    await dialog
      .getByRole("button", { name: "Back to editing", exact: true })
      .click();
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(dialog).toBeHidden();
    await page.reload();
    await expect(referralRow(page, title)).toHaveCount(1);
    await expect(referralRow(page, title)).toContainText("Pending");
    const saved = await request.get(`${apiBaseUrl()}/api/v1/referral/`, {
      headers: adminApiHeaders(),
      params: { encounter: encounterId, patient: patientId },
    });
    expect(saved.ok()).toBeTruthy();
    expect(await saved.json()).toMatchObject({
      count: 1,
      results: [{ title }],
    });
  });
});
