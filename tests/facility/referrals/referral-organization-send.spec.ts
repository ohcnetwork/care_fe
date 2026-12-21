import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import {
  adminApiHeaders,
  apiBaseUrl,
  questionBlock,
} from "tests/helper/questionnaireV2";
import { createReferralAvailabilityFixture } from "tests/helper/referrals";
import { createRoleUser, newSignedInPage } from "tests/helper/roleUser";
import { expectAndDismissToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import { encounterReferralsUrl, referralRow } from "./referralUi";

test.use({ storageState: "tests/.auth/user.json" });

test("a doctor sends a referral to an organization, whose member finds it in Incoming referrals", async ({
  browser,
  request,
}) => {
  test.slow();
  const facilityId = getFacilityId();
  const organizationResponse = await request.post(
    `${apiBaseUrl()}/api/v1/organization/`,
    {
      headers: adminApiHeaders(),
      data: {
        name: `Referral network ${faker.string.alphanumeric(8)}`,
        description: "Organization referral destination",
        org_type: "govt",
        metadata: {},
      },
    },
  );
  expect(organizationResponse.ok(), await organizationResponse.text()).toBe(
    true,
  );
  const organization = (await organizationResponse.json()) as {
    id: string;
    name: string;
  };
  const { patientId, encounterId } =
    await createQuestionnaireEncounter(facilityId);
  const availability = await createReferralAvailabilityFixture(request, {
    patientId,
    encounterId,
    destinationOrganizationId: organization.id,
  });
  const title = `Tele-consult ${availability.suffix}`;
  const reason = `Second opinion on imaging ${availability.suffix}`;
  const doctor = await createRoleUser({ role: "Doctor" });
  const member = await createRoleUser({
    role: "Doctor",
    governmentOrganizationId: organization.id,
  });
  const sender = await newSignedInPage(browser, doctor);
  const page = sender.page;
  const dialog = page.getByRole("dialog", {
    name: "Request form",
    exact: true,
  });
  try {
    await test.step("Choose the organization's unit in New Referral", async () => {
      await page.goto(
        encounterReferralsUrl(facilityId, patientId, encounterId),
      );
      await page
        .getByRole("button", { name: "New Referral", exact: true })
        .click();
      await dialog
        .getByRole("combobox", { name: "Refer to", exact: true })
        .click();
      await page
        .getByRole("option", { name: "Organizations", exact: true })
        .click();
      await dialog
        .getByRole("combobox", { name: "Referral unit", exact: true })
        .click();
      await page
        .getByRole("combobox", { name: "Search referral units", exact: true })
        .fill(availability.availabilityName);
      await page
        .getByRole("option")
        .filter({ hasText: availability.availabilityName })
        .click();
    });

    await test.step("Answer the questions, review and send", async () => {
      await dialog
        .getByRole("textbox", { name: "Referral title", exact: true })
        .fill(title);
      await questionBlock(page, "Referral reason")
        .getByRole("textbox")
        .fill(reason);
      await dialog
        .getByRole("button", { name: "Review referral", exact: true })
        .click();
      await expect(dialog).toContainText(reason);
      await dialog
        .getByRole("button", { name: "Send referral", exact: true })
        .click();
      await expect(dialog).toBeHidden();
      await expectAndDismissToast(page, "Referral sent");
    });

    await test.step("The referral offers no appointment or consultation", async () => {
      const row = referralRow(page, title);
      await expect(row).toContainText("Pending");
      await row.getByRole("link", { name: title, exact: true }).click();
      await expect(
        page.getByRole("heading", { name: title, level: 1 }),
      ).toBeVisible();
      await expect(page.getByText(reason, { exact: true })).toBeVisible();
      await expect(
        page.getByRole("link", { name: "Book appointment", exact: true }),
      ).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "Start Consultation", exact: true }),
      ).toHaveCount(0);
      await expect(
        page.getByRole("region", {
          name: "Appointment and visit",
          exact: true,
        }),
      ).toHaveCount(0);
    });
  } finally {
    await sender.context.close();
  }

  await test.step("A member of the organization finds it under Incoming referrals", async () => {
    const { context, page: memberPage } = await newSignedInPage(
      browser,
      member,
    );
    try {
      await memberPage.goto(`/organization/${organization.id}`);
      await memberPage
        .getByRole("tab", { name: "Referrals", exact: true })
        .click();
      await expect(memberPage).toHaveURL(
        (url) => url.pathname === `/organization/${organization.id}/referrals`,
      );
      await expect(
        memberPage.getByRole("heading", {
          name: "Incoming referrals",
          exact: true,
        }),
      ).toBeVisible();
      const row = referralRow(memberPage, title);
      await expect(row).toContainText("Pending");
      await expect(row).toContainText(availability.availabilityName);
    } finally {
      await context.close();
    }
  });
});
