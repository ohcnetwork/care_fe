import { faker } from "@faker-js/faker";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { createDepartment, createFacility } from "tests/helper/facilitySeed";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import {
  createReferralAvailabilityFixture,
  createReferralFixture,
  updateReferralAvailability,
} from "tests/helper/referrals";
import { createRoleUser, newSignedInPage } from "tests/helper/roleUser";
import { getFacilityId } from "tests/support/facilityId";

import {
  discussion,
  encounterReferralsUrl,
  openReferralActions,
  referralRow,
  responsesSection,
  selectReferralDepartment,
} from "./referralUi";

test.use({ storageState: "tests/.auth/user.json" });

/** Opens a page signed in with a saved storage state. Close its context when done. */
async function pageAs(browser: Browser, storageState: string) {
  const context = await browser.newContext({ storageState });
  return { context, page: await context.newPage() };
}

/** A disposable user whose only role is Staff in a new department. */
async function departmentOnlyMember(
  request: Parameters<typeof createDepartment>[0],
) {
  const department = await createDepartment(request, getFacilityId(), {
    name: `Referral clinic ${faker.string.alphanumeric(8)}`,
  });
  const user = await createRoleUser({
    role: "Staff",
    facilityOrganizationId: department.id,
  });
  return { department, user };
}

async function expectReadOnlyReferral(page: Page, title: string) {
  await expect(
    page.getByRole("heading", { name: title, level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Start referral", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Manage assignees", exact: true }),
  ).toHaveCount(0);
  await expect(
    responsesSection(page).getByRole("link", { name: "Respond", exact: true }),
  ).toHaveCount(0);
  await expect(
    discussion(page).getByText(
      "You do not have permission to send or edit messages in this discussion.",
      { exact: true },
    ),
  ).toBeVisible();
  const menu = await openReferralActions(page);
  // Without write access the menu only offers to copy the link.
  await expect(menu.getByRole("menuitem")).toHaveText(["Copy link"]);
  await expect(menu.getByText("Change status", { exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");
}

test.describe("Referral permissions", () => {
  test("staff cannot configure referral availability", async ({ browser }) => {
    const { context, page } = await pageAs(browser, "tests/.auth/staff.json");
    try {
      await page.goto(`/facility/${getFacilityId()}/settings/referrals`);
      await expect(
        page.getByRole("heading", {
          name: "Referral availability",
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        page.getByText("You cannot configure this destination", {
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        page.getByText(
          "Choose a department where you have permission to manage referral availability, or contact your administrator.",
          { exact: true },
        ),
      ).toBeVisible();
      await expect(
        page.getByRole("button", {
          name: "Add referral availability",
          exact: true,
        }),
      ).toHaveCount(0);
      await expect(
        page.getByRole("textbox", {
          name: "Search referral availability",
          exact: true,
        }),
      ).toHaveCount(0);
      // The settings navigation omits the page (the breadcrumb still names it).
      await expect(
        page.getByRole("link", { name: "Departments", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("link", {
          name: "Referral availability",
          exact: true,
          disabled: false,
        }),
      ).toHaveCount(0);
    } finally {
      await context.close();
    }
  });

  test("a department-only member is asked to pick their department", async ({
    browser,
    request,
  }) => {
    const facilityId = getFacilityId();
    const { department, user } = await departmentOnlyMember(request);
    const fixture = await createReferralFixture(request, {
      destinationDepartmentId: department.id,
    });
    const { context, page } = await newSignedInPage(browser, user);
    try {
      await page.goto(`/facility/${facilityId}/referrals`);
      await expect(
        page.getByText("You do not have access to these referrals", {
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        page.getByText(
          "Your permissions do not allow you to view referrals in this scope. Contact your facility administrator if you need access.",
          { exact: true },
        ),
      ).toBeVisible();
      await selectReferralDepartment(page, department.name);
      await expect(page).toHaveURL(
        (url) => url.searchParams.get("referralDepartment") === department.id,
      );
      await expect(
        page.getByText("Showing referrals sent to the selected department.", {
          exact: true,
        }),
      ).toBeVisible();
      await expect(referralRow(page, fixture.title)).toContainText("Pending");
      await expect(
        page.getByText("You do not have access to these referrals", {
          exact: true,
        }),
      ).toHaveCount(0);
    } finally {
      await context.close();
    }
  });

  test("explains restricted and missing referrals", async ({
    browser,
    request,
  }) => {
    const { user } = await departmentOnlyMember(request);
    // Sent to the facility, where the department member has no role.
    const fixture = await createReferralFixture(request);
    const { context, page } = await newSignedInPage(browser, user);
    try {
      await page.goto(fixture.path);
      await expect(
        page.getByText("Referral details are restricted", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText(
          "You can see this referral in the list, but your permissions do not allow you to open its details. Contact your facility administrator for access.",
          { exact: true },
        ),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: fixture.title }),
      ).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Retry" })).toHaveCount(0);

      await page.goto(`${fixture.path}/respond`);
      await expect(
        page.getByText("Referral details are restricted", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Save response", exact: true }),
      ).toHaveCount(0);

      await page.goto(`/referrals/${faker.string.uuid()}`);
      await expect(
        page.getByText("Referral not found", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText(
          "This referral is unavailable. Check the link or return to your referral list.",
          { exact: true },
        ),
      ).toBeVisible();
    } finally {
      await context.close();
    }
  });

  test("an inactive destination leaves receiving-end staff read-only", async ({
    browser,
    request,
  }) => {
    // The referral comes from another facility, so the receiving staff's only
    // access is the facility destination.
    const origin = await createFacility(request);
    const { patientId, encounterId } = await createQuestionnaireEncounter(
      origin.id,
    );
    const fixture = await createReferralFixture(request, {
      facilityId: origin.id,
      patientId,
      encounterId,
      destinationFacilityId: getFacilityId(),
    });
    const staff = await pageAs(browser, "tests/.auth/staff.json");
    const facilityAdmin = await pageAs(
      browser,
      "tests/.auth/facilityAdmin.json",
    );
    try {
      await test.step("While active, receiving staff can start and respond", async () => {
        await staff.page.goto(fixture.path);
        await expect(
          staff.page.getByRole("button", {
            name: "Start referral",
            exact: true,
          }),
        ).toBeVisible();
        await expect(
          responsesSection(staff.page).getByRole("link", {
            name: "Respond",
            exact: true,
          }),
        ).toBeVisible();
      });

      await updateReferralAvailability(request, fixture.availabilityId, {
        status: "inactive",
      });

      await test.step("Once inactive, staff can only read the referral", async () => {
        await staff.page.reload();
        await expectReadOnlyReferral(staff.page, fixture.title);
        await expect(
          staff.page.getByText("Specialist assessment requested", {
            exact: true,
          }),
        ).toBeVisible();
      });

      await test.step("The respond page is read only for staff", async () => {
        await staff.page.goto(`${fixture.path}/respond`);
        await expect(
          staff.page.getByText("Read only", { exact: true }),
        ).toBeVisible();
        await expect(
          staff.page.getByText(
            "You can view this referral, but you do not have permission to add a response.",
            { exact: true },
          ),
        ).toBeVisible();
        await expect(
          staff.page.getByRole("button", {
            name: "Save response",
            exact: true,
          }),
        ).toHaveCount(0);
        await staff.page
          .getByRole("link", { name: "Return to referral", exact: true })
          .click();
        await expect(staff.page).toHaveURL(
          (url) => url.pathname === fixture.path,
        );
      });

      await test.step("A facility admin, who manages the destination, can still act", async () => {
        await facilityAdmin.page.goto(fixture.path);
        await expect(
          facilityAdmin.page.getByRole("button", {
            name: "Start referral",
            exact: true,
          }),
        ).toBeVisible();
        await expect(
          responsesSection(facilityAdmin.page).getByRole("link", {
            name: "Respond",
            exact: true,
          }),
        ).toBeVisible();
        const menu = await openReferralActions(facilityAdmin.page);
        await expect(
          menu.getByRole("menuitem", { name: "Edit referral", exact: true }),
        ).toBeVisible();
      });
    } finally {
      await staff.context.close();
      await facilityAdmin.context.close();
    }
  });

  test("another user can read and reply to a message but not edit it", async ({
    page,
    browser,
    request,
  }) => {
    const fixture = await createReferralFixture(request);
    const adminMessage = `Please review the echo ${fixture.suffix}`;
    const staffMessage = `Echo reviewed, booking clinic ${fixture.suffix}`;
    const messagesOf = (target: Page) =>
      discussion(target).getByRole("list", {
        name: "Discussion messages",
        exact: true,
      });

    await test.step("The admin posts a message", async () => {
      await page.goto(fixture.path);
      await discussion(page)
        .getByRole("textbox", { name: "Message", exact: true })
        .fill(adminMessage);
      await discussion(page)
        .getByRole("button", { name: "Send message", exact: true })
        .click();
      await expect(
        messagesOf(page).getByText(adminMessage, { exact: true }),
      ).toBeVisible();
    });

    const staff = await pageAs(browser, "tests/.auth/staff.json");
    try {
      await test.step("Staff sees it without Edit message, and replies", async () => {
        await staff.page.goto(fixture.path);
        const received = messagesOf(staff.page)
          .getByRole("listitem")
          .filter({ hasText: adminMessage });
        await expect(received).toContainText("Admin User");
        await expect(
          received.getByRole("button", { name: "Edit message", exact: true }),
        ).toHaveCount(0);
        await discussion(staff.page)
          .getByRole("textbox", { name: "Message", exact: true })
          .fill(staffMessage);
        await discussion(staff.page)
          .getByRole("button", { name: "Send message", exact: true })
          .click();
        const own = messagesOf(staff.page)
          .getByRole("listitem")
          .filter({ hasText: staffMessage });
        await expect(
          own.getByRole("button", { name: "Edit message", exact: true }),
        ).toBeVisible();
        await expect(
          discussion(staff.page).getByLabel("2 messages", { exact: true }),
        ).toBeVisible();
      });
    } finally {
      await staff.context.close();
    }

    await test.step("The admin cannot edit the staff member's reply", async () => {
      await page.reload();
      const reply = messagesOf(page)
        .getByRole("listitem")
        .filter({ hasText: staffMessage });
      await expect(reply).toBeVisible();
      await expect(
        reply.getByRole("button", { name: "Edit message", exact: true }),
      ).toHaveCount(0);
      await expect(
        messagesOf(page)
          .getByRole("listitem")
          .filter({ hasText: adminMessage })
          .getByRole("button", { name: "Edit message", exact: true }),
      ).toBeVisible();
    });
  });

  test("restricted destinations are hidden from senders without access", async ({
    browser,
    request,
  }) => {
    const facilityId = getFacilityId();
    const department = await createDepartment(request, facilityId, {
      name: `Restricted clinic ${faker.string.alphanumeric(8)}`,
    });
    // The encounter belongs to the department too, so its member can refer from it.
    const { patientId, encounterId } = await createQuestionnaireEncounter(
      facilityId,
      { organizations: [department.id] },
    );
    const restricted = await createReferralAvailabilityFixture(request, {
      destinationDepartmentId: department.id,
      isPublic: false,
    });
    const open = await createReferralAvailabilityFixture(request, {
      destinationDepartmentId: department.id,
    });
    const member = await createRoleUser({
      role: "Staff",
      facilityOrganizationId: department.id,
    });
    const searchUnits = async (page: Page, name: string) => {
      const dialog = page.getByRole("dialog", {
        name: "Request form",
        exact: true,
      });
      await dialog
        .getByRole("combobox", { name: "Referral unit", exact: true })
        .click();
      await page
        .getByRole("combobox", { name: "Search referral units", exact: true })
        .fill(name);
    };
    const openNewReferral = async (page: Page) => {
      await page.goto(
        encounterReferralsUrl(facilityId, patientId, encounterId),
      );
      await page
        .getByRole("button", { name: "New Referral", exact: true })
        .click();
      const dialog = page.getByRole("dialog", {
        name: "Request form",
        exact: true,
      });
      await dialog
        .getByRole("combobox", { name: "Refer to", exact: true })
        .click();
      await page
        .getByRole("option", { name: "Departments", exact: true })
        .click();
    };

    await test.step("Facility staff outside the department only find the public destination", async () => {
      const staff = await pageAs(browser, "tests/.auth/staff.json");
      try {
        await openNewReferral(staff.page);
        await searchUnits(staff.page, restricted.availabilityName);
        await expect(
          staff.page.getByText("No referral units found", { exact: true }),
        ).toBeVisible();
        await staff.page
          .getByRole("combobox", { name: "Search referral units", exact: true })
          .fill(open.availabilityName);
        await expect(
          staff.page
            .getByRole("option")
            .filter({ hasText: open.availabilityName }),
        ).toBeVisible();
      } finally {
        await staff.context.close();
      }
    });

    await test.step("A member of the receiving department finds the restricted destination", async () => {
      const { context, page } = await newSignedInPage(browser, member);
      try {
        await openNewReferral(page);
        await searchUnits(page, restricted.availabilityName);
        await expect(
          page
            .getByRole("option")
            .filter({ hasText: restricted.availabilityName }),
        ).toBeVisible();
      } finally {
        await context.close();
      }
    });
  });
});
