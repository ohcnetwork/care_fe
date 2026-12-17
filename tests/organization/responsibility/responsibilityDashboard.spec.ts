import { type Locator, type Page, expect, test } from "@playwright/test";
import {
  createOrganization,
  createUserViaApi,
  linkUserToOrganization,
} from "tests/helper/governanceApi";
import {
  HEALTH_DEPARTMENT,
  RESPONSIBILITY_MANAGER,
  RESPONSIBILITY_MEMBER,
  responsibilityIdByName,
  setManagingResponsibility,
} from "tests/helper/responsibility";
import { newSignedInPage } from "tests/helper/roleUser";

// Flows: "View your responsibilities" and the effect of "Link
// responsibilities to each other". The fixture "Health Department" manages
// the "Nurse" responsibility (see tests/helper/responsibility.ts).

const DESIGNATION = /^(Admin|Manager|Member)$/;

async function openResponsibilitiesTab(page: Page): Promise<Locator> {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: /^Good (Morning|Afternoon|Evening),/ }),
  ).toBeVisible();
  const tab = page.getByRole("tab", { name: "Responsibilities" });
  await tab.click();
  await expect(tab).toHaveAttribute("aria-selected", "true");
  const panel = page.getByRole("tabpanel");
  await expect(
    panel.getByText(
      "These are the responsibilities - such as doctors, nurses, technicians, volunteers, or staff - that you are affiliated with.",
    ),
  ).toBeVisible();
  return panel;
}

/** A responsibility card on the dashboard, found by its heading. */
function responsibilityCard(panel: Locator, name: string): Locator {
  return panel.getByRole("link").filter({
    has: panel.page().getByRole("heading", { name, exact: true }),
  });
}

/** The "Role in <name>" column header of the responsibility's Users table. */
function roleColumn(page: Page, name: string): Locator {
  return page.getByRole("columnheader", { name: `Role in ${name}` });
}

test.describe("View your responsibilities", () => {
  test("shows each responsibility with the user's designation and opens its users", async ({
    browser,
  }) => {
    const nurseId = await responsibilityIdByName("Nurse");
    const { context, page } = await newSignedInPage(
      browser,
      RESPONSIBILITY_MANAGER,
    );
    try {
      const panel = await openResponsibilitiesTab(page);

      await test.step("The card subtitle is the user's designation", async () => {
        const healthDepartment = responsibilityCard(panel, HEALTH_DEPARTMENT);
        await expect(healthDepartment).toBeVisible();
        await expect(
          healthDepartment.getByText("Manager", { exact: true }),
        ).toBeVisible();
      });

      await test.step("A managed responsibility shows with no subtitle", async () => {
        const nurse = responsibilityCard(panel, "Nurse");
        await expect(nurse).toBeVisible();
        await expect(nurse.getByText(DESIGNATION)).toHaveCount(0);
      });

      await test.step("Search filters the cards by name", async () => {
        await panel.getByRole("textbox", { name: "Search" }).fill("nurs");
        await expect(panel.getByRole("link")).toHaveCount(1);
        await expect(responsibilityCard(panel, "Nurse")).toBeVisible();
        await panel
          .getByRole("textbox", { name: "Search" })
          .fill("no such responsibility");
        await expect(panel.getByText("No Results Found")).toBeVisible();
        await expect(panel.getByRole("link")).toHaveCount(0);
        await panel.getByRole("textbox", { name: "Search" }).fill("nurs");
      });

      await test.step("The card opens the Users list of the responsibility", async () => {
        await responsibilityCard(panel, "Nurse").click();
        await expect(page).toHaveURL(
          new RegExp(`/responsibilities/${nurseId}$`),
        );
        await expect(
          page.getByRole("heading", { name: "Nurse", exact: true }),
        ).toBeVisible();
        await expect(roleColumn(page, "Nurse")).toBeVisible();
        // Other specs add people to "Nurse", newest first: search for
        // care-nurse instead of expecting it on the first page.
        await page
          .getByRole("textbox", { name: "Search by username" })
          .fill("care-nurse");
        const nurseRow = page
          .getByRole("row")
          .filter({ hasText: "@care-nurse" });
        await expect(nurseRow.getByRole("cell").nth(1)).toHaveText("Nurse");
      });
    } finally {
      await context.close();
    }
  });

  test("a Member without permission to list users lands on Patients", async ({
    browser,
  }) => {
    const healthDepartmentId = await responsibilityIdByName(HEALTH_DEPARTMENT);
    const { context, page } = await newSignedInPage(
      browser,
      RESPONSIBILITY_MEMBER,
    );
    try {
      const panel = await openResponsibilitiesTab(page);

      // A Member does not hold "Can Manage Connected Role Organizations", so
      // the responsibilities that Health Department manages do not show.
      const healthDepartment = responsibilityCard(panel, HEALTH_DEPARTMENT);
      await expect(
        healthDepartment.getByText("Member", { exact: true }),
      ).toBeVisible();
      await expect(panel.getByRole("link")).toHaveCount(1);
      await expect(responsibilityCard(panel, "Nurse")).toHaveCount(0);
      // The Search box shows only when the tab has more than one card.
      await expect(panel.getByRole("textbox", { name: "Search" })).toHaveCount(
        0,
      );

      await healthDepartment.click();
      await expect(page).toHaveURL(
        new RegExp(`/responsibilities/${healthDepartmentId}/patients$`),
      );
      await expect(
        page.getByRole("heading", { name: HEALTH_DEPARTMENT, exact: true }),
      ).toBeVisible();
      await expect(roleColumn(page, HEALTH_DEPARTMENT)).toHaveCount(0);
    } finally {
      await context.close();
    }
  });

  test("the responsibility switcher moves between responsibilities and back to the dashboard", async ({
    browser,
  }) => {
    const healthDepartmentId = await responsibilityIdByName(HEALTH_DEPARTMENT);
    const nurseId = await responsibilityIdByName("Nurse");
    const { context, page } = await newSignedInPage(
      browser,
      RESPONSIBILITY_MANAGER,
    );
    try {
      await page.goto(`/responsibilities/${healthDepartmentId}`);
      await expect(roleColumn(page, HEALTH_DEPARTMENT)).toBeVisible();

      await test.step("The sidebar lists the responsibilities as links", async () => {
        const sidebar = page.locator('[data-sidebar="sidebar"]');
        await expect(
          sidebar.getByRole("link", { name: "Nurse", exact: true }),
        ).toHaveAttribute("href", `/responsibilities/${nurseId}`);
        await expect(
          sidebar.getByRole("link", { name: HEALTH_DEPARTMENT, exact: true }),
        ).toHaveAttribute("href", `/responsibilities/${healthDepartmentId}`);
      });

      await test.step("The switcher lists responsibilities with the user's role", async () => {
        const switcher = page.getByRole("button", {
          name: HEALTH_DEPARTMENT,
          exact: true,
        });
        await expect(switcher).toContainText("Manager");
        await switcher.click();
        const menu = page.getByRole("menu");
        await expect(
          menu.getByRole("menuitem", { name: "View Dashboard" }),
        ).toBeVisible();
        await expect(
          menu.getByRole("menuitem", {
            name: `${HEALTH_DEPARTMENT} Manager`,
            exact: true,
          }),
        ).toHaveAttribute("aria-current", "page");
        const nurse = menu.getByRole("menuitem", {
          name: "Nurse",
          exact: true,
        });
        await expect(nurse).not.toHaveAttribute("aria-current", /.+/);
        await nurse.click();
      });

      await test.step("Selecting a responsibility opens it", async () => {
        await expect(page).toHaveURL(
          new RegExp(`/responsibilities/${nurseId}$`),
        );
        await expect(roleColumn(page, "Nurse")).toBeVisible();
        await expect(
          page.getByRole("button", { name: "Nurse", exact: true }),
        ).toBeVisible();
      });

      await test.step("View Dashboard goes back to the dashboard", async () => {
        await page.getByRole("button", { name: "Nurse", exact: true }).click();
        await page
          .getByRole("menu")
          .getByRole("menuitem", { name: "View Dashboard" })
          .click();
        await expect(page).toHaveURL(/\/$/);
        await expect(
          page.getByRole("heading", {
            name: /^Good (Morning|Afternoon|Evening),/,
          }),
        ).toBeVisible();
      });
    } finally {
      await context.close();
    }
  });

  test("a new link gives a managing responsibility's Manager the managed responsibility", async ({
    browser,
  }) => {
    const healthDepartmentId = await responsibilityIdByName(HEALTH_DEPARTMENT);
    const responsibility = await createOrganization({ org_type: "role" });
    const member = await createUserViaApi();
    await linkUserToOrganization(responsibility.id, member.id, "Member");
    await setManagingResponsibility(responsibility.id, healthDepartmentId);
    let linked = true;

    const { context, page } = await newSignedInPage(
      browser,
      RESPONSIBILITY_MANAGER,
    );
    try {
      await test.step("The managed responsibility shows without a designation", async () => {
        const panel = await openResponsibilitiesTab(page);
        await panel
          .getByRole("textbox", { name: "Search" })
          .fill(responsibility.name);
        const card = responsibilityCard(panel, responsibility.name);
        await expect(card).toBeVisible();
        await expect(card.getByText(DESIGNATION)).toHaveCount(0);
        await card.click();
      });

      await test.step("The Manager can list its users", async () => {
        await expect(page).toHaveURL(
          new RegExp(`/responsibilities/${responsibility.id}$`),
        );
        await expect(roleColumn(page, responsibility.name)).toBeVisible();
        const row = page
          .getByRole("row")
          .filter({ hasText: `@${member.username}` });
        await expect(row.getByRole("cell").nth(1)).toHaveText("Member");
      });

      await test.step("Removing the link takes the access away", async () => {
        await setManagingResponsibility(
          responsibility.id,
          healthDepartmentId,
          "remove",
        );
        linked = false;
        const panel = await openResponsibilitiesTab(page);
        await panel
          .getByRole("textbox", { name: "Search" })
          .fill(responsibility.name);
        await expect(panel.getByText("No Results Found")).toBeVisible();
        await expect(
          responsibilityCard(panel, responsibility.name),
        ).toHaveCount(0);
      });
    } finally {
      await context.close();
      // While linked, care-role-manager sees one more responsibility.
      if (linked) {
        await setManagingResponsibility(
          responsibility.id,
          healthDepartmentId,
          "remove",
        );
      }
    }
  });
});
