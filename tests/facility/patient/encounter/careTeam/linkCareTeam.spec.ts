import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

const careTeamDialog = (page: Page) =>
  page.getByRole("dialog", { name: "Manage Care Team" });

const openCareTeamDialog = async (page: Page) => {
  await page.getByRole("tab", { name: "Actions" }).click();
  // The page also renders an sr-only "Manage Care Team" button as its
  // keyboard-shortcut target; click the one in the Actions tab.
  await page
    .getByRole("tabpanel", { name: "Actions", exact: true })
    .getByRole("button", { name: "Manage Care Team" })
    .click();
  await expect(careTeamDialog(page)).toBeVisible();
};

// Departments match the search too ("admin" finds Administration).
const staffOption = (page: Page, username: string) =>
  page
    .getByRole("group", { name: "Staff" })
    .getByRole("option", { name: username })
    .first();

// The picker asks for the member's role in the same panel next.
const pickMember = async (page: Page, username: string) => {
  await careTeamDialog(page)
    .getByRole("button", { name: "Add Member" })
    .click();
  await page.getByPlaceholder("Search staff or departments").fill(username);
  await staffOption(page, username).click();
};

// Types without clicking: picking a member moves focus to the role search.
const pickRole = async (page: Page, role: string) => {
  await page.keyboard.type(role);
  await expect(page.getByPlaceholder("Select Role")).toHaveValue(role);
  await page.getByRole("option", { name: role, exact: true }).click();
};

test.describe("Manage care team for an encounter", () => {
  let facilityId: string;
  let selectedRole: string;
  let selectedUsername: string;

  const TEST_USERNAMES = ["care-doctor", "admin"];
  const TEST_ROLES = [
    "Primary healthcare service",
    "Acupuncturist",
    "Orthotist and prosthetist",
  ];

  test.beforeEach(async ({ page }) => {
    facilityId = getFacilityId();
    selectedUsername = faker.helpers.arrayElement(TEST_USERNAMES);
    selectedRole = faker.helpers.arrayElement(TEST_ROLES);
    // Each test gets its own encounter: on a shared one, a parallel test
    // adds or removes members while this test counts on them.
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(facilityId);
    await page.goto(
      `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/updates`,
    );
  });

  test.describe("Adding members", () => {
    test("Add a care team member with role", async ({ page }) => {
      await test.step("Open care team sheet", async () => {
        await openCareTeamDialog(page);
      });

      await test.step("Pick member and role", async () => {
        await pickMember(page, selectedUsername);
        await pickRole(page, selectedRole);
      });

      await test.step("Verify member added", async () => {
        await expectToast(page, /member added successfully/i);
        await page.keyboard.press("Escape");
        await expect(
          careTeamDialog(page).getByText(selectedRole),
        ).toBeVisible();
      });
    });

    test("Members already on the team can't be picked again", async ({
      page,
    }) => {
      await test.step("Open care team sheet", async () => {
        await openCareTeamDialog(page);
      });

      await test.step("Add member first time", async () => {
        await pickMember(page, selectedUsername);
        await pickRole(page, selectedRole);
        await expectToast(page, /member added successfully/i);
      });

      await test.step("Search for the same member again", async () => {
        // Picking a role returns to the staff search, with focus in it.
        await page.keyboard.type(selectedUsername);
        await expect(
          page.getByPlaceholder("Search staff or departments"),
        ).toHaveValue(selectedUsername);
        const option = staffOption(page, selectedUsername);
        await expect(option).toBeDisabled();
        await expect(option.getByText("Added", { exact: true })).toBeVisible();
      });
    });
  });

  test("Closing before picking a role does not add the member", async ({
    page,
  }) => {
    await test.step("Open care team sheet", async () => {
      await openCareTeamDialog(page);
    });

    await test.step("Pick member without a role", async () => {
      await pickMember(page, selectedUsername);
      await expect(page.getByPlaceholder("Select Role")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByPlaceholder("Select Role")).toBeHidden();
    });

    await test.step("Close sheet", async () => {
      await page.getByRole("button", { name: "Close" }).click();
      await expect(careTeamDialog(page)).toBeHidden();
    });

    await test.step("Verify member was not added", async () => {
      await openCareTeamDialog(page);
      await expect(
        careTeamDialog(page).getByText("No care team members"),
      ).toBeVisible();
    });
  });
});
