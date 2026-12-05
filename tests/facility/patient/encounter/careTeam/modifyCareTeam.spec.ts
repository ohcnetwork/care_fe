import { expect, type Page, test } from "@playwright/test";
import {
  careTeamCard,
  careTeamMembers,
  careTeamSheet,
  getCareTeam,
  inOrder,
  openCareTeamSheetFromCard,
  practitionerRoles,
  type SeededMember,
  setCareTeam,
} from "tests/facility/patient/encounter/careTeam/careTeamHelpers";
import {
  createLifecycleEncounter,
  encounterAction,
  openEncounter,
  openEncounterActions,
} from "tests/facility/patient/encounter/encounterLifecycle";
import { apiRequest } from "tests/helper/roleUser";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";

test.use({ storageState: "tests/.auth/user.json" });

// Modify the care team (flows/clinical/care-team/modify-the-care-team): mark
// another member as primary, remove members (the next one becomes primary),
// and change a role by removing and adding the member again.

const confirmRemove = (page: Page) =>
  page.getByRole("alertdialog", { name: "Confirm Removing Member" });

/** The Remove (X) button of the member at this position in the sheet. */
const removeButton = (page: Page, index: number) =>
  careTeamSheet(page)
    .getByRole("button", { name: "Remove", exact: true })
    .nth(index);

/** A fixture user as a care team member, with a clinical role. */
async function fixtureMember(
  username: string,
  role: SeededMember["role"],
): Promise<SeededMember> {
  const user = await apiRequest<{
    id: string;
    first_name: string;
    last_name: string;
  }>(`/api/v1/users/${username}/`);
  return { id: user.id, name: `${user.first_name} ${user.last_name}`, role };
}

test.describe("Modify the care team", () => {
  test("Mark as Primary moves the member to the top and persists", async ({
    page,
  }) => {
    const encounter = await createLifecycleEncounter();
    const [first, second] = await careTeamMembers(2);
    await setCareTeam(encounter.encounterId, [first, second]);
    await openEncounter(page, encounter);
    await openCareTeamSheetFromCard(page);
    const sheet = careTeamSheet(page);

    await test.step("The first member is primary; only the other can be marked", async () => {
      await expect(sheet).toHaveText(
        inOrder(first.name, "Primary", first.role.display, second.name),
      );
      await expect(sheet.getByText("Primary", { exact: true })).toHaveCount(1);
      await expect(
        sheet.getByRole("button", { name: "Mark as Primary" }),
      ).toHaveCount(1);
    });

    await test.step("Mark the second member as primary", async () => {
      await sheet.getByRole("button", { name: "Mark as Primary" }).click();
      await expectToast(page, "Primary member updated");
      await expect(sheet).toHaveText(
        inOrder(second.name, "Primary", second.role.display, first.name),
      );
      await expect(sheet.getByText("Primary", { exact: true })).toHaveCount(1);
    });

    await test.step("The new order stays after a reload, on the card too", async () => {
      expect(
        (await getCareTeam(encounter.encounterId)).map(
          ({ member }) => member.id,
        ),
      ).toEqual([second.id, first.id]);
      await page.reload();
      await expect(careTeamCard(page)).toHaveText(
        inOrder(second.name, "Primary", first.name),
      );
    });
  });

  test("removing asks first and passes the primary role on", async ({
    page,
  }) => {
    const encounter = await createLifecycleEncounter();
    const [first, second] = await careTeamMembers(2);
    await setCareTeam(encounter.encounterId, [first, second]);
    await openEncounter(page, encounter);
    await openCareTeamSheetFromCard(page);
    const sheet = careTeamSheet(page);

    await test.step("Cancel keeps the member", async () => {
      await removeButton(page, 0).click();
      await expect(confirmRemove(page)).toContainText(
        `Are you sure you want to remove ${first.name} from the care team?`,
      );
      await confirmRemove(page).getByRole("button", { name: "Cancel" }).click();
      await expect(confirmRemove(page)).toBeHidden();
      await expect(sheet.getByText(first.name, { exact: true })).toBeVisible();
      expect(await getCareTeam(encounter.encounterId)).toHaveLength(2);
    });

    await test.step("Removing the primary member makes the next one primary", async () => {
      await removeButton(page, 0).click();
      await confirmRemove(page)
        .getByRole("button", { name: /^Remove/ })
        .click();
      await expectAndDismissToast(page, "Member removed successfully");
      await expect(sheet.getByText(first.name, { exact: true })).toHaveCount(0);
      await expect(sheet).toHaveText(inOrder(second.name, "Primary"));
      await expect(
        sheet.getByRole("button", { name: "Mark as Primary" }),
      ).toHaveCount(0);
    });

    await test.step("Removing the last member empties the team", async () => {
      await removeButton(page, 0).click();
      await expect(confirmRemove(page)).toContainText(
        `Are you sure you want to remove ${second.name} from the care team?`,
      );
      await confirmRemove(page)
        .getByRole("button", { name: /^Remove/ })
        .click();
      await expectToast(page, "Member removed successfully");
      await expect(sheet.getByText("No care team members")).toBeVisible();
      expect(await getCareTeam(encounter.encounterId)).toEqual([]);
    });

    await test.step("The card reads No care team", async () => {
      await sheet.getByRole("button", { name: "Close" }).click();
      await expect(sheet).toBeHidden();
      await expect(
        careTeamCard(page).getByText("No care team", { exact: true }),
      ).toBeVisible();
    });
  });

  test("a new role means removing the member and adding them again", async ({
    page,
  }) => {
    const encounter = await createLifecycleEncounter();
    const [oldRole, otherRole, newRole] = await practitionerRoles(3);
    const doctor = await fixtureMember("care-doctor", oldRole);
    const nurse = await fixtureMember("care-nurse", otherRole);
    await setCareTeam(encounter.encounterId, [doctor, nurse]);
    await openEncounter(page, encounter);
    await openCareTeamSheetFromCard(page);
    const sheet = careTeamSheet(page);

    await test.step("Remove the doctor", async () => {
      await removeButton(page, 0).click();
      await confirmRemove(page)
        .getByRole("button", { name: /^Remove/ })
        .click();
      await expectAndDismissToast(page, "Member removed successfully");
      await expect(sheet.getByText(doctor.name, { exact: true })).toHaveCount(
        0,
      );
    });

    await test.step("Add the doctor again with the new role", async () => {
      await sheet.getByRole("button", { name: "Add Member" }).click();
      await page
        .getByPlaceholder("Search staff or departments")
        .fill("care-doctor");
      const option = page
        .getByRole("group", { name: "Staff" })
        .getByRole("option")
        .filter({ has: page.getByText("care-doctor", { exact: true }) });
      // Removed members can be picked again.
      await expect(option.getByText("Added", { exact: true })).toHaveCount(0);
      await option.click();
      // Picking a member moves focus to the role search.
      await page.keyboard.type(newRole.display);
      await expect(page.getByPlaceholder("Select Role")).toHaveValue(
        newRole.display,
      );
      await page
        .getByRole("option", { name: newRole.display, exact: true })
        .click();
      await expectToast(page, "Member added successfully");
      await page.keyboard.press("Escape");
    });

    await test.step("The doctor is last, with the new role", async () => {
      await expect(sheet).toHaveText(
        inOrder(
          nurse.name,
          "Primary",
          otherRole.display,
          doctor.name,
          newRole.display,
        ),
      );
      await expect(sheet.getByText(oldRole.display)).toHaveCount(0);
      const team = await getCareTeam(encounter.encounterId);
      expect(team.map(({ member }) => member.id)).toEqual([
        nurse.id,
        doctor.id,
      ]);
      expect(team[1].role.code).toBe(newRole.code);
    });
  });

  test.describe("on a small screen", () => {
    test.use({ viewport: { width: 600, height: 900 } });

    test("the ⋮ menu marks a member as primary and removes one", async ({
      page,
    }) => {
      const encounter = await createLifecycleEncounter();
      const [first, second] = await careTeamMembers(2);
      await setCareTeam(encounter.encounterId, [first, second]);
      await openEncounter(page, encounter);
      const actions = await openEncounterActions(page);
      await encounterAction(actions, "Manage Care Team").click();
      const sheet = careTeamSheet(page);
      await expect(sheet).toBeVisible();
      const moreOptions = sheet.getByRole("button", { name: "More options" });

      await test.step("The row buttons give way to a menu", async () => {
        await expect(moreOptions).toHaveCount(2);
        await expect(
          sheet.getByRole("button", { name: "Mark as Primary" }),
        ).toHaveCount(0);
        await expect(
          sheet.getByRole("button", { name: "Remove", exact: true }),
        ).toHaveCount(0);
      });

      await test.step("Mark as Primary from the second member's menu", async () => {
        await moreOptions.nth(0).click();
        // The primary member's menu has only Remove.
        await expect(
          page.getByRole("menuitem", { name: "Remove" }),
        ).toBeVisible();
        await expect(
          page.getByRole("menuitem", { name: "Mark as Primary" }),
        ).toHaveCount(0);
        await page.keyboard.press("Escape");
        await moreOptions.nth(1).click();
        await page.getByRole("menuitem", { name: "Mark as Primary" }).click();
        await expectAndDismissToast(page, "Primary member updated");
        await expect(sheet).toHaveText(
          inOrder(second.name, "Primary", first.name),
        );
      });

      await test.step("Remove from the menu", async () => {
        await moreOptions.nth(1).click();
        await page.getByRole("menuitem", { name: "Remove" }).click();
        await expect(confirmRemove(page)).toContainText(
          `Are you sure you want to remove ${first.name} from the care team?`,
        );
        await confirmRemove(page)
          .getByRole("button", { name: "Remove", exact: true })
          .click();
        await expectToast(page, "Member removed successfully");
        await expect(sheet.getByText(first.name, { exact: true })).toHaveCount(
          0,
        );
        expect(
          (await getCareTeam(encounter.encounterId)).map(
            ({ member }) => member.id,
          ),
        ).toEqual([second.id]);
      });
    });
  });
});
