import {
  expect,
  test,
  type Browser,
  type Locator,
  type Page,
} from "@playwright/test";

import { deleteRoles } from "tests/helper/rbac";
import {
  createRoleUser,
  newSignedInPage,
  rolePermissionSlugs,
  type RoleUser,
} from "tests/helper/roleUser";

/**
 * The facility sidebar hides Billing, its lists, Services and Referrals from
 * roles that can't read them. Each role here is the Volunteer role without
 * some read permissions (on this backend Volunteer reads accounts, invoices,
 * payments and services, but not referrals).
 */

const READ_ACCOUNT = "can_read_account";
const READ_INVOICE = "can_read_invoice";
const READ_PAYMENT = "can_read_payment_reconciliation";
const READ_SERVICE = "can_read_healthcare_service";
const READ_REFERRAL = "can_read_referral";

const sidebar = (page: Page) => page.locator('[data-sidebar="sidebar"]');
const link = (scope: Locator, name: string) =>
  scope.getByRole("link", { name, exact: true });
const billing = (scope: Locator) =>
  scope.getByRole("button", { name: "Billing", exact: true });

const createdRoles: string[] = [];

test.afterAll(async () => {
  await deleteRoles(createdRoles);
});

/** A facility user whose role is Volunteer without the `removed` permissions. */
async function volunteerWithout(...removed: string[]): Promise<RoleUser> {
  const volunteer = await rolePermissionSlugs("Volunteer", "FACILITY");
  for (const slug of removed) expect(volunteer).toContain(slug);
  const user = await createRoleUser({
    permissions: volunteer.filter((slug) => !removed.includes(slug)),
  });
  createdRoles.push(user.role.id);
  return user;
}

/** Opens the facility overview as the user, with the sidebar expanded. */
async function openFacility(
  browser: Browser,
  user: RoleUser,
  run: (navigation: Locator) => Promise<void>,
) {
  const { context, page } = await newSignedInPage(browser, user, {
    viewport: { width: 1280, height: 900 },
  });
  try {
    await context.addCookies([
      {
        name: "sidebar:state",
        value: "true",
        url: test.info().project.use.baseURL!,
      },
    ]);
    await page.goto(`/facility/${user.facilityId}/overview`);
    const navigation = sidebar(page);
    await expect(link(navigation, "Overview")).toBeVisible();
    await expect(link(navigation, "Settings")).toBeVisible();
    await run(navigation);
  } finally {
    await context.close();
  }
}

test.describe("Facility sidebar by read permissions", () => {
  test("Billing is hidden for a role that reads no accounts, invoices or payments", async ({
    browser,
  }) => {
    const user =
      await test.step("Create a user whose role reads no billing", () =>
        volunteerWithout(READ_ACCOUNT, READ_INVOICE, READ_PAYMENT));

    await test.step("The sidebar has no Billing and no billing links", async () => {
      await openFacility(browser, user, async (navigation) => {
        await expect(billing(navigation)).toHaveCount(0);
        for (const name of ["Accounts", "Invoices", "Payments"]) {
          await expect(link(navigation, name)).toHaveCount(0);
        }
      });
    });
  });

  const partialBilling = [
    { removed: [READ_PAYMENT], shown: ["Accounts", "Invoices"] },
    { removed: [READ_ACCOUNT, READ_PAYMENT], shown: ["Invoices"] },
    { removed: [READ_ACCOUNT, READ_INVOICE], shown: ["Payments"] },
  ];
  for (const { removed, shown } of partialBilling) {
    test(`Billing lists only ${shown.join(" and ")} for a role that reads only those`, async ({
      browser,
    }) => {
      const user =
        await test.step(`Create a user whose role reads only ${shown.join(" and ")}`, () =>
          volunteerWithout(...removed));

      await test.step(`Billing lists only ${shown.join(" and ")}`, async () => {
        await openFacility(browser, user, async (navigation) => {
          await billing(navigation).click();
          for (const name of ["Accounts", "Invoices", "Payments"]) {
            await expect(link(navigation, name)).toHaveCount(
              shown.includes(name) ? 1 : 0,
            );
          }
        });
      });
    });
  }

  test("Services and Referrals show only with their read permissions", async ({
    browser,
  }) => {
    await test.step("Without either permission both are hidden", async () => {
      const user = await volunteerWithout(READ_SERVICE);
      await openFacility(browser, user, async (navigation) => {
        await expect(link(navigation, "Services")).toHaveCount(0);
        await expect(link(navigation, "Referrals")).toHaveCount(0);
        await expect(link(navigation, "Resource")).toBeVisible();
      });
    });

    await test.step("Volunteer reads services but not referrals", async () => {
      const permissions = await rolePermissionSlugs("Volunteer", "FACILITY");
      expect(permissions).not.toContain(READ_REFERRAL);
      const user = await createRoleUser({ role: "Volunteer" });
      await openFacility(browser, user, async (navigation) => {
        await expect(link(navigation, "Services")).toBeVisible();
        await expect(link(navigation, "Referrals")).toHaveCount(0);
      });
    });

    await test.step("A role with both permissions sees both", async () => {
      const user = await createRoleUser({ role: "Staff" });
      await openFacility(browser, user, async (navigation) => {
        await expect(link(navigation, "Services")).toBeVisible();
        await expect(link(navigation, "Referrals")).toBeVisible();
      });
    });
  });
});
