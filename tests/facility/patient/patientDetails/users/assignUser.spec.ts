import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import { escapeRegExp, formatPhone } from "tests/helper/patientForm";
import {
  assignUserToPatient,
  createSeededPatient,
} from "tests/helper/patientSeed";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import {
  createRoleUser,
  newSignedInPage,
  type RoleUser,
} from "tests/helper/roleUser";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

const NO_USERS = "No User Assigned to this patient";

const assignSheet = (page: Page) =>
  page.getByRole("dialog", { name: "Assign User to Patient" });
const assignButton = (page: Page) =>
  assignSheet(page).getByRole("button", { name: "Assign to Patient" });

/**
 * The card of an assigned user on the Users tab: the innermost element
 * with both the username and the "Phone Number" label.
 */
function userCard(page: Page, username: string) {
  return page
    .getByRole("main")
    .locator("div")
    .filter({ has: page.getByText(username, { exact: true }) })
    .filter({ has: page.getByText("Phone Number", { exact: true }) })
    .last();
}

/** The card's only button is the (unlabelled) trash button. */
const removeButton = (page: Page, username: string) =>
  userCard(page, username).getByRole("button");

async function openUsersTab(page: Page, facilityId: string, patientId: string) {
  await page.goto(`/facility/${facilityId}/patient/${patientId}/users`);
  await expect(page.getByRole("tab", { name: "Users" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
}

async function openAssignUserSheet(page: Page) {
  await page.getByRole("button", { name: "Assign User" }).click();
  await expect(assignSheet(page)).toBeVisible();
  await expect(
    assignSheet(page).getByText(
      "Search for a user and assign a role to add them to the patient.",
    ),
  ).toBeVisible();
}

async function searchUser(page: Page, text: string) {
  await assignSheet(page).getByRole("combobox").first().click();
  await page.getByRole("combobox", { name: "Search", exact: true }).fill(text);
}

async function selectUser(page: Page, username: string) {
  await searchUser(page, username);
  // An option reads "<name> <username>".
  await page
    .getByRole("option", { name: new RegExp(`\\s${escapeRegExp(username)}$`) })
    .click();
}

async function selectRole(page: Page, role: string) {
  await assignSheet(page)
    .getByRole("combobox")
    .filter({ hasText: "Select Role" })
    .click();
  await page.getByRole("combobox", { name: "Search Roles" }).fill(role);
  // An option reads "<role> <description>".
  await page
    .getByRole("option", { name: new RegExp(`^${escapeRegExp(role)}\\b`) })
    .click();
}

async function assignUser(page: Page, username: string, role: string) {
  await openAssignUserSheet(page);
  await selectUser(page, username);
  await selectRole(page, role);
  await assignButton(page).click();
}

test.describe("Assign users to a patient", () => {
  let facilityId: string;
  let patientId: string;

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    ({ patientId } = await createQuestionnaireEncounter(facilityId));
  });

  test("Assign user to patient", async ({ page }) => {
    await test.step("The patient starts with no users", async () => {
      await openUsersTab(page, facilityId, patientId);
      await expect(page.getByText(NO_USERS)).toBeVisible();
    });

    await test.step("Assign a user as Nurse", async () => {
      await assignUser(page, "admin", "Nurse");
      await expectToast(page, "User added to patient successfully");
      await expect(assignSheet(page)).toHaveCount(0);
      // The card lists the user's name and username.
      await expect(userCard(page, "admin")).toContainText("Admin User");
      await expect(page.getByText(NO_USERS)).toHaveCount(0);
    });

    await test.step("Remove the user after confirming", async () => {
      await removeButton(page, "admin").click();
      const dialog = page.getByRole("alertdialog", { name: "Remove User" });
      await expect(dialog).toContainText(
        "Are you sure you want to remove Admin User from the patient?",
      );
      await dialog.getByRole("button", { name: "Remove" }).click();
      await expectToast(page, "User removed successfully");
      await expect(page.getByText(NO_USERS)).toBeVisible();
    });
  });

  test("Cancel user assignment without selecting role", async ({ page }) => {
    await test.step("Without a role, Assign to Patient stays disabled", async () => {
      await openUsersTab(page, facilityId, patientId);
      await openAssignUserSheet(page);
      await selectUser(page, "care-doctor");
      await expect(assignButton(page)).toBeDisabled();
    });

    await test.step("Closing the sheet adds no user", async () => {
      await assignSheet(page).getByRole("button", { name: "Close" }).click();
      await expect(page.getByText(NO_USERS)).toBeVisible();
    });
  });

  test("Assign to Patient waits for a user and a role", async ({ page }) => {
    const user = await createRoleUser({ role: "Staff" });
    await openUsersTab(page, facilityId, patientId);
    await openAssignUserSheet(page);
    await expect(assignButton(page)).toBeDisabled();

    await test.step("An unknown name finds no user", async () => {
      await searchUser(page, `nobody-${faker.string.alphanumeric(12)}`);
      await expect(page.getByText("No Users Found")).toBeVisible();
      await page.keyboard.press("Escape");
    });

    await test.step("The selected user's details show; a role is still needed", async () => {
      await selectUser(page, user.username);
      const sheet = assignSheet(page);
      await expect(sheet).toContainText(`${user.firstName} ${user.lastName}`);
      await expect(sheet).toContainText(`Username${user.username}`);
      await expect(sheet).toContainText(
        `Phone Number${formatPhone(user.phoneNumber)}`,
      );
      await expect(assignButton(page)).toBeDisabled();
    });

    await test.step("Choosing a role enables Assign to Patient", async () => {
      await selectRole(page, "Doctor");
      await expect(assignButton(page)).toBeEnabled();
    });
  });

  test("a user cannot be assigned to the patient twice", async ({ page }) => {
    const user = await createRoleUser({ role: "Staff" });
    await assignUserToPatient(patientId, user.id, "Doctor");

    await test.step("Assigning an assigned user again is refused", async () => {
      await openUsersTab(page, facilityId, patientId);
      await expect(userCard(page, user.username)).toBeVisible();
      await assignUser(page, user.username, "Staff");
      await expectToast(page, "User already exists");
      await expect(assignSheet(page)).toBeVisible();
    });

    await test.step("The user is still listed once", async () => {
      await assignSheet(page).getByRole("button", { name: "Close" }).click();
      await expect(
        page.getByRole("main").getByText(user.username, { exact: true }),
      ).toHaveCount(1);
    });
  });

  test("the remove dialog names only the user of the card", async ({
    page,
  }) => {
    test.fixme(
      true,
      "With two users assigned, one trash click opens a Remove User dialog for every assigned user (expected one, naming that card's user): PatientUsers.tsx:272-282 renders a dialog in each card with open={!!userToRemove} and the card's own user.",
    );
    const first = await createRoleUser({ role: "Staff" });
    const second = await createRoleUser({ role: "Staff" });
    await assignUserToPatient(patientId, first.id, "Nurse");
    await assignUserToPatient(patientId, second.id, "Doctor");
    await openUsersTab(page, facilityId, patientId);
    await expect(userCard(page, second.username)).toBeVisible();

    await removeButton(page, first.username).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toHaveCount(1);
    await expect(dialog).toContainText(
      `Are you sure you want to remove ${first.firstName} ${first.lastName} from the patient?`,
    );
    await dialog.getByRole("button", { name: "Remove" }).click();
    await expectToast(page, "User removed successfully");
    await expect(
      page.getByRole("main").getByText(first.username, { exact: true }),
    ).toHaveCount(0);
    await expect(userCard(page, second.username)).toBeVisible();
  });

  test("users without permission to update the patient cannot assign or remove users", async ({
    browser,
  }) => {
    const assigned = await createRoleUser({ role: "Staff" });
    await assignUserToPatient(patientId, assigned.id, "Nurse");
    const volunteer = await createRoleUser({ role: "Volunteer" });
    await assignUserToPatient(patientId, volunteer.id, "Volunteer");

    const { context, page } = await newSignedInPage(browser, volunteer);
    try {
      await test.step("The volunteer sees the users but cannot change them", async () => {
        await openUsersTab(page, facilityId, patientId);
        await expect(userCard(page, assigned.username)).toBeVisible();
        await expect(
          page.getByRole("button", { name: "Assign User" }),
        ).toHaveCount(0);
        await expect(removeButton(page, assigned.username)).toHaveCount(0);
      });
    } finally {
      await context.close();
    }
  });
});

test.describe("Access through assignment", () => {
  test("an assigned user gains access to the patient; others do not", async ({
    page,
    browser,
  }) => {
    const facilityId = getFacilityId();
    // No encounter: a role in the facility is not a role on this patient.
    const patient = await createSeededPatient();
    const assignee: RoleUser = await createRoleUser({ role: "Staff" });
    const unrelated = await createRoleUser({ role: "Staff" });
    const assigneeSession = await newSignedInPage(browser, assignee);
    const unrelatedSession = await newSignedInPage(browser, unrelated);
    const profileUrl = `/facility/${facilityId}/patient/${patient.id}/demography`;

    try {
      await test.step("Before the assignment, the user cannot open the patient", async () => {
        await assigneeSession.page.goto(profileUrl);
        await expect(
          assigneeSession.page.getByText("Patient Not Found"),
        ).toBeVisible();
      });

      await test.step("Assign the user as Nurse", async () => {
        await openUsersTab(page, facilityId, patient.id);
        await assignUser(page, assignee.username, "Nurse");
        await expectToast(page, "User added to patient successfully");
        const card = userCard(page, assignee.username);
        await expect(card).toContainText(
          `${assignee.firstName} ${assignee.lastName}`,
        );
        await expect(card).toContainText(
          `Phone Number${formatPhone(assignee.phoneNumber)}`,
        );
      });

      await test.step("The assigned user now opens the patient", async () => {
        await assigneeSession.page.reload();
        await expect(
          assigneeSession.page.getByRole("heading", { name: "General Info" }),
        ).toBeVisible();
        await expect(
          assigneeSession.page.locator("#general-info"),
        ).toContainText(patient.name);
      });

      await test.step("An unrelated user still cannot", async () => {
        await unrelatedSession.page.goto(profileUrl);
        await expect(
          unrelatedSession.page.getByText("Patient Not Found"),
        ).toBeVisible();
        await expect(unrelatedSession.page.getByText(patient.name)).toHaveCount(
          0,
        );
      });
    } finally {
      await assigneeSession.context.close();
      await unrelatedSession.context.close();
    }
  });
});
