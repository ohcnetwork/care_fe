import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import {
  createUserViaApi,
  linkUserToOrganization,
  type OrganizationRead,
} from "tests/helper/governanceApi";
import {
  createArea,
  deleteOrganizationIfPresent,
  FIXTURE_STATE,
  testDistrict,
  userRow,
} from "tests/helper/governmentOrganization";
import { deleteRoles } from "tests/helper/rbac";
import {
  apiRequest,
  createCustomRole,
  createRoleUser,
  newSignedInPage,
} from "tests/helper/roleUser";
import { expectToast } from "tests/helper/ui";

// Flow: "Open a government organization (hierarchy)", as members with
// different roles and as a person who is not a member. The organizations are
// created below a test district, so their breadcrumb starts with the fixture
// state and that district.

const breadcrumb = (page: Page) => page.locator('[data-slot="breadcrumb"]');

/** The breadcrumb items: the parents' links, then the current organization. */
const breadcrumbItems = (page: Page) => breadcrumb(page).getByRole("link");

const orgHeading = (page: Page, name: string) =>
  page.getByRole("heading", { name, exact: true, level: 1 });

/** Creates a ward (administrative unit) below `parent`. */
function createWard(parent: string, description: string) {
  return apiRequest<OrganizationRead>("/api/v1/organization/", {
    body: {
      name: `E2E Ward ${faker.string.alphanumeric(8)}`,
      description,
      org_type: "govt",
      parent,
      metadata: { govt_org_type: "ward" },
      active: true,
    },
  });
}

test.describe("Open a government organization", () => {
  test("a member opens a sub-organization and returns through the breadcrumb", async ({
    browser,
  }) => {
    const district = await testDistrict();
    const parent = await createArea();
    const description = `E2E: ${faker.lorem.words(4)}`;
    const ward = await createWard(parent.id, description);
    const member = await createRoleUser({
      role: "Staff",
      governmentOrganizationId: parent.id,
    });
    const { context, page } = await newSignedInPage(browser, member);
    try {
      await test.step("The Governance tab lists only the direct membership", async () => {
        await page.goto("/");
        await page.getByRole("tab", { name: "Governance" }).click();
        const cards = page.getByRole("tabpanel").getByRole("link");
        await expect(cards).toHaveCount(1);
        await expect(cards).toContainText(parent.name);
        await cards.click();
      });

      await test.step("The organization page shows its parents, tabs and sub-organizations", async () => {
        await expect(page).toHaveURL(new RegExp(`/organization/${parent.id}$`));
        await expect(orgHeading(page, parent.name)).toBeVisible();
        await expect(breadcrumbItems(page)).toHaveText([
          FIXTURE_STATE,
          district.name,
          parent.name,
        ]);
        await expect(page.getByRole("tab")).toHaveText([
          "Organizations",
          "Users",
          "Patients",
          "Referrals",
          "Facilities",
          "Service accounts",
        ]);
        await expect(
          page.getByRole("tab", { name: "Organizations" }),
        ).toHaveAttribute("aria-selected", "true");

        await expect(page.getByRole("columnheader")).toHaveText([
          "Organization",
          "Administrative unit",
          "Type",
          "Actions",
        ]);
        const cells = page
          .getByRole("row")
          .filter({ hasText: ward.name })
          .getByRole("cell");
        await expect(cells.nth(0)).toContainText(ward.name);
        await expect(cells.nth(0)).toContainText(description);
        await expect(cells.nth(1)).toHaveText("Ward");
        await expect(cells.nth(2)).toHaveText("Government");
      });

      await test.step("The organization switcher offers the dashboard and the membership", async () => {
        await page.getByRole("button", { name: "My Organizations" }).click();
        await expect(
          page.getByRole("menuitem", { name: "View Dashboard" }),
        ).toBeVisible();
        await expect(
          page.getByRole("menuitem", { name: parent.name }),
        ).toBeVisible();
        await page.keyboard.press("Escape");
      });

      await test.step("Open the sub-organization", async () => {
        await page.getByRole("link", { name: `Open ${ward.name}` }).click();
        await expect(page).toHaveURL(
          new RegExp(`/organization/${parent.id}/children/${ward.id}$`),
        );
        await expect(orgHeading(page, ward.name)).toBeVisible();
        await expect(breadcrumbItems(page)).toHaveText([
          FIXTURE_STATE,
          district.name,
          parent.name,
          ward.name,
        ]);
        await expect(
          page.getByText("No sub-organizations found"),
        ).toBeVisible();
        // The role in the parent gives the same tabs here.
        await expect(page.getByRole("tab")).toHaveCount(6);
      });

      await test.step("The breadcrumb opens the same tab of the parent", async () => {
        await page.getByRole("tab", { name: "Users" }).click();
        await expect(page).toHaveURL(new RegExp(`/children/${ward.id}/users$`));
        await expect(page.getByText("No Users Found")).toBeVisible();
        await breadcrumb(page)
          .getByRole("link", { name: parent.name, exact: true })
          .click();
        await expect(page).toHaveURL(
          new RegExp(`/children/${parent.id}/users$`),
        );
        await expect(orgHeading(page, parent.name)).toBeVisible();
        await expect(page.getByRole("tab", { name: "Users" })).toHaveAttribute(
          "aria-selected",
          "true",
        );
        await expect(userRow(page, member.username)).toBeVisible();
      });
    } finally {
      await context.close();
      await deleteOrganizationIfPresent(ward.id);
      await deleteOrganizationIfPresent(parent.id);
    }
  });

  test("tabs follow the member's role", async ({ browser }) => {
    const area = await createArea();
    const volunteer = await createRoleUser({
      role: "Volunteer",
      governmentOrganizationId: area.id,
    });
    // A role that only lets its holder view the organization. It gets the
    // Facility context only, so government organization role lists stay as
    // they are; the membership API does not check the context.
    const viewOnly = await createCustomRole({
      permissions: ["can_view_organization"],
      contexts: ["FACILITY"],
    });
    const viewer = await createUserViaApi();
    await linkUserToOrganization(area.id, viewer.id, viewOnly.name);
    try {
      await test.step("A Volunteer has no referral tabs", async () => {
        const { context, page } = await newSignedInPage(browser, volunteer);
        try {
          await page.goto(`/organization/${area.id}`);
          await expect(orgHeading(page, area.name)).toBeVisible();
          await expect(page.getByRole("tab")).toHaveText([
            "Organizations",
            "Users",
            "Patients",
            "Facilities",
            "Service accounts",
          ]);
          await expect(
            page.getByRole("tab", { name: "Referrals" }),
          ).toHaveCount(0);
        } finally {
          await context.close();
        }
      });

      await test.step("With a single tab the tab row is hidden", async () => {
        const { context, page } = await newSignedInPage(browser, viewer);
        try {
          await page.goto(`/organization/${area.id}`);
          await expect(orgHeading(page, area.name)).toBeVisible();
          await expect(
            page.getByText("No sub-organizations found"),
          ).toBeVisible();
          await expect(page.getByRole("tab")).toHaveCount(0);
        } finally {
          await context.close();
        }
      });
    } finally {
      await deleteOrganizationIfPresent(area.id);
      await deleteRoles([viewOnly.id]);
    }
  });

  test("a person who is not a member sees no tabs and cannot list its users", async ({
    browser,
  }) => {
    const district = await testDistrict();
    const area = await createArea();
    const ward = await createWard(area.id, "");
    const outsider = await createUserViaApi();
    const { context, page } = await newSignedInPage(browser, outsider);
    try {
      await test.step("The page shows the name, breadcrumb and sub-organizations only", async () => {
        await page.goto(`/organization/${area.id}`);
        await expect(orgHeading(page, area.name)).toBeVisible();
        await expect(breadcrumbItems(page)).toHaveText([
          FIXTURE_STATE,
          district.name,
          area.name,
        ]);
        await expect(
          page.getByRole("link", { name: `Open ${ward.name}` }),
        ).toBeVisible();
        await expect(page.getByRole("tab")).toHaveCount(0);
      });

      await test.step("The Users page refuses to list the members", async () => {
        await page.goto(`/organization/${area.id}/users`);
        await expectToast(
          page,
          "User does not have the required permission to list users",
        );
        await expect(page.getByText("No Users Found")).toBeVisible();
        await expect(
          page.getByRole("button", { name: "Link User" }),
        ).toHaveCount(0);
      });
    } finally {
      await context.close();
      await deleteOrganizationIfPresent(ward.id);
      await deleteOrganizationIfPresent(area.id);
    }
  });
});
