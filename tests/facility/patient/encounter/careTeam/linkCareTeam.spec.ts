import { faker } from "@faker-js/faker";
import {
  careTeamCard,
  careTeamMembers,
  inOrder,
  setCareTeam,
} from "tests/facility/patient/encounter/careTeam/careTeamHelpers";
import {
  createLifecycleEncounter,
  newStaffPage,
  openEncounter,
  sidePanelTab,
} from "tests/facility/patient/encounter/encounterLifecycle";
import { setEncounterStatus } from "tests/helper/encounter";
import { userDisplayName } from "tests/helper/files";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { apiRequest } from "tests/helper/roleUser";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";
import { expect, test, type Page } from "tests/test";

test.use({ storageState: "tests/.auth/user.json" });

const careTeamDialog = (page: Page) =>
  page.getByRole("dialog", { name: "Manage Care Team" });

const openCareTeamDialog = async (page: Page) => {
  await page.getByRole("tab", { name: "Actions" }).click();
  await page
    .getByRole("tabpanel", { name: "Actions" })
    .getByRole("button", { name: "Manage Care Team" })
    .click();
  await expect(careTeamDialog(page)).toBeVisible();
};

// Departments match the search too ("admin" finds Administration), and so do
// other users ("admin" finds care-fac-admin): match the username line.
const staffOption = (page: Page, username: string) =>
  page
    .getByRole("group", { name: "Staff" })
    .getByRole("option")
    .filter({ has: page.getByText(username, { exact: true }) });

// The picker asks for the member's role in the same panel next.
const pickMember = async (page: Page, username: string) => {
  await careTeamDialog(page)
    .getByRole("button", { name: "Add Member" })
    .click();
  await page.getByPlaceholder("Search staff or departments").fill(username);
  await staffOption(page, username).click();
};

/** The name the app shows for a user: first and last name, else the username. */
const formatUserName = (
  username: string,
  user: { first_name: string; last_name: string },
) =>
  [user.first_name, user.last_name]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(" ") || username;

// Types without clicking: picking a member moves focus to the role search.
const pickRole = async (page: Page, role: string) => {
  await page.keyboard.type(role);
  await expect(page.getByPlaceholder("Select Role")).toHaveValue(role);
  await page.getByRole("option", { name: role, exact: true }).click();
};

/** Enter picks the person found first, even once departments load above them. */
const pickWithLateDepartments = async (page: Page, username: string) => {
  const name = userDisplayName(await apiRequest(`/api/v1/users/${username}/`));
  let showDepartments = () => {};
  const held = new Promise<void>((resolve) => {
    showDepartments = resolve;
  });
  await page.route(
    new RegExp(`/organizations/\\?.*name=${username}`),
    async (route) => {
      const response = await route.fetch({
        url: route.request().url().replace(`name=${username}`, "name="),
      });
      await held;
      await route.fulfill({ response });
    },
  );

  await page.getByPlaceholder("Search staff or departments").fill(username);
  const person = staffOption(page, username);
  await expect(person).toHaveAttribute("aria-selected", "true");

  showDepartments();
  await expect(
    page.getByRole("group", { name: "Departments" }).getByRole("option"),
  ).toHaveCount(5);
  await expect(person).toHaveAttribute("aria-selected", "true");
  await expect(person).toBeInViewport({ ratio: 0.9 });

  await page.keyboard.press("Enter");
  await expect(
    page.getByText(`Role for ${name}`, { exact: true }),
  ).toBeVisible();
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

  test("The first member becomes primary and shows on the care team card", async ({
    page,
  }) => {
    const user = await apiRequest<{ first_name: string; last_name: string }>(
      `/api/v1/users/${selectedUsername}/`,
    );
    const name = formatUserName(selectedUsername, user);

    await test.step("Add the first member", async () => {
      await openCareTeamDialog(page);
      await expect(
        careTeamDialog(page).getByText("No care team members"),
      ).toBeVisible();
      await pickMember(page, selectedUsername);
      await pickRole(page, selectedRole);
      await expectToast(page, /member added successfully/i);
      await page.keyboard.press("Escape");
    });

    await test.step("The sheet marks the member as primary", async () => {
      await expect(careTeamDialog(page)).toHaveText(
        inOrder(name, "Primary", selectedRole),
      );
      await expect(
        careTeamDialog(page).getByRole("button", { name: "Mark as Primary" }),
      ).toHaveCount(0);
      await careTeamDialog(page).getByRole("button", { name: "Close" }).click();
      await expect(careTeamDialog(page)).toBeHidden();
    });

    await test.step("The care team card shows the member", async () => {
      await page.getByRole("tab", { name: "Details", exact: true }).click();
      await expect(careTeamCard(page)).toHaveText(
        inOrder(name, selectedRole, "Primary"),
      );
      await page.reload();
      await expect(careTeamCard(page)).toHaveText(
        inOrder(name, selectedRole, "Primary"),
      );
    });
  });

  test("A heading hides when nothing under it matches", async ({ page }) => {
    const group = (name: string) =>
      page.getByRole("group", { name, exact: true });
    const noMatch = faker.string.alphanumeric(20);
    await page.route("**/valueset/favourites_by_slug/**", (route) =>
      route.fulfill({
        json: [
          {
            system: "http://snomed.info/sct",
            code: "starred-role",
            display: "Starred test role",
          },
        ],
      }),
    );

    await test.step("Search staff", async () => {
      await openCareTeamDialog(page);
      await careTeamDialog(page)
        .getByRole("button", { name: "Add Member" })
        .click();
      await expect(group("Staff")).toBeVisible();
      const search = page.getByPlaceholder("Search staff or departments");
      await search.fill(noMatch);
      await expect(page.getByText("No results", { exact: true })).toBeVisible();
      await expect(group("Staff")).toHaveCount(0);
      await search.fill(selectedUsername);
      await staffOption(page, selectedUsername).click();
    });

    await test.step("Search roles", async () => {
      await expect(group("Starred")).toBeVisible();
      await expect(group("Roles")).toBeVisible();
      await page.getByPlaceholder("Select Role").fill(noMatch);
      await expect(page.getByText("No results", { exact: true })).toBeVisible();
      await expect(group("Starred")).toHaveCount(0);
      await expect(group("Roles")).toHaveCount(0);
    });
  });

  test("Enter picks the highlighted person when departments load late", async ({
    page,
  }) => {
    await openCareTeamDialog(page);
    await careTeamDialog(page)
      .getByRole("button", { name: "Add Member" })
      .click();
    await pickWithLateDepartments(page, "care-doctor");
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

test("People who can still be picked come before current members", async ({
  page,
}) => {
  const encounter = await createLifecycleEncounter();
  const members = await careTeamMembers(8);
  await setCareTeam(encounter.encounterId, members);
  const search = page.getByPlaceholder("Search staff or departments");
  const doctor = staffOption(page, "care-doctor");

  // The search returns the current members first.
  await page.route(/\/facility\/[^/]+\/users\/\?/, async (route) => {
    const response = await route.fetch();
    const staff = await response.json();
    const added = members.map(({ id, name }) => ({
      ...staff.results[0],
      id,
      first_name: name,
      username: name,
    }));
    await route.fulfill({
      response,
      json: { ...staff, results: [...added, ...staff.results] },
    });
  });

  await test.step("The first search shows the person who can be picked", async () => {
    await openEncounter(page, encounter);
    await openCareTeamDialog(page);
    await careTeamDialog(page)
      .getByRole("button", { name: "Add Member" })
      .click();
    await search.fill("care-doctor");
    await expect(
      page.getByRole("group", { name: "Staff" }).getByRole("option").first(),
    ).toContainText("care-doctor");
    await expect(doctor).toHaveAttribute("aria-selected", "true");
    await expect(doctor).toBeInViewport({ ratio: 1 });
  });

  await test.step("Returning to that search does too", async () => {
    await search.fill("care-nurse");
    await expect(staffOption(page, "care-nurse")).toBeVisible();
    await search.fill("care-doctor");
    await expect(doctor).toHaveAttribute("aria-selected", "true");
    await expect(doctor).toBeInViewport({ ratio: 1 });
  });

  await test.step("Enter picks them after departments load late", async () => {
    await pickWithLateDepartments(page, "care-staff");
  });

  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test.describe("Who can change the care team", () => {
  test("Staff can open the sheet, but the save is refused", async ({
    browser,
  }) => {
    const encounter = await createLifecycleEncounter();
    const { context, page } = await newStaffPage(browser);
    try {
      await test.step("Staff picks a member and a role", async () => {
        await openEncounter(page, encounter);
        await openCareTeamDialog(page);
        await pickMember(page, "care-doctor");
        await pickRole(page, "Acupuncturist");
      });

      await test.step("The save is refused and the care team stays empty", async () => {
        await expectToast(
          page,
          "You do not have permission to update encounter",
        );
        await expect(page.getByText(/member added successfully/i)).toHaveCount(
          0,
        );
        await page.keyboard.press("Escape");
        await expect(
          careTeamDialog(page).getByText("No care team members"),
        ).toBeVisible();
        const { care_team } = await apiRequest<{ care_team: unknown[] }>(
          `/api/v1/encounter/${encounter.encounterId}/`,
        );
        expect(care_team).toEqual([]);
      });
    } finally {
      await context.close();
    }
  });

  test("A discharged encounter can still change its care team", async ({
    page,
  }) => {
    const encounter = await createLifecycleEncounter({ encounterClass: "imp" });
    await setEncounterStatus(encounter.encounterId, "discharged");

    await test.step("The discharged encounter offers Manage Care Team", async () => {
      await openEncounter(page, encounter);
      await expect(
        careTeamCard(page).getByRole("button", { name: "Manage Care Team" }),
      ).toBeVisible();
    });

    await test.step("Pick a member and a role", async () => {
      await openCareTeamDialog(page);
      await pickMember(page, "care-doctor");
      await pickRole(page, "Acupuncturist");
    });

    await test.step("The member is added to the care team", async () => {
      await expectToast(page, /member added successfully/i);
      await page.keyboard.press("Escape");
      await expect(careTeamDialog(page)).toHaveText(
        inOrder("Primary", "Acupuncturist"),
      );
    });
  });

  test("A closed encounter shows View Care Team without any controls", async ({
    page,
  }) => {
    const encounter = await createLifecycleEncounter();
    const [member] = await careTeamMembers(1);
    await setCareTeam(encounter.encounterId, [member]);
    await setEncounterStatus(encounter.encounterId, "completed");

    await test.step("Open the closed encounter", async () => {
      await openEncounter(page, encounter);
    });

    await test.step("The care team card has no controls", async () => {
      const card = careTeamCard(page, "View Care Team");
      await expect(card).toHaveText(
        inOrder("View Care Team", member.name, member.role.display, "Primary"),
      );
      await expect(card.getByRole("button")).toHaveCount(0);
      await expect(careTeamCard(page, "Manage Care Team")).toHaveCount(0);
      await expect(sidePanelTab(page, "Actions")).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "Add Member" }),
      ).toHaveCount(0);
    });
  });

  test("Another encounter picked from Encounter History is read-only", async ({
    page,
  }) => {
    const encounter = await createLifecycleEncounter();
    const other = await createLifecycleEncounter({
      patientId: encounter.patientId,
    });
    const [member] = await careTeamMembers(1);
    await setCareTeam(other.encounterId, [member]);

    await test.step("The encounter picked from Encounter History is read-only", async () => {
      // Encounter History opens the other encounter in this one's page.
      await page.goto(
        `${encounter.path}/updates?selectedEncounter=${other.encounterId}`,
      );
      const card = careTeamCard(page, "View Care Team");
      await expect(card).toHaveText(
        inOrder("View Care Team", member.name, "Primary"),
      );
      await expect(card.getByRole("button")).toHaveCount(0);
      await expect(sidePanelTab(page, "Actions")).toHaveCount(0);
    });

    await test.step("The encounter that was opened can still be changed", async () => {
      // The encounter that was opened can still be changed.
      await page.goto(`${encounter.path}/updates`);
      await expect(careTeamCard(page, "Manage Care Team")).toBeVisible();
      await expect(sidePanelTab(page, "Actions")).toBeVisible();
    });
  });
});
