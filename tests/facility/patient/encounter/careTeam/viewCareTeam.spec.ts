import { expect, type Page, test } from "@playwright/test";
import {
  careTeamCard,
  careTeamMembers,
  inOrder,
  setCareTeam,
} from "tests/facility/patient/encounter/careTeam/careTeamHelpers";
import {
  createLifecycleEncounter,
  getEncounter,
  openEncounter,
} from "tests/facility/patient/encounter/encounterLifecycle";

test.use({ storageState: "tests/.auth/user.json" });

// View the care team (flows/clinical/care-team/view-the-care-team): the care
// team card on the Details tab, the Care Team line on a narrow screen, and
// the primary member on encounter cards and in the encounter list.

const listUrl = (facilityId: string, patientId: string) =>
  `/facility/${facilityId}/encounters/patients/all?patient_filter=${patientId}`;

const cards = (page: Page) => page.locator('[data-cy="encounter-card"]');
const rows = (page: Page) => page.locator('[data-cy="encounter-row"]');

test.describe("View the care team", () => {
  test("the card shows up to three members, then all of them", async ({
    page,
  }) => {
    const encounter = await createLifecycleEncounter();
    const members = await careTeamMembers(4);
    const [first, second, third, fourth] = members;
    const card = careTeamCard(page);

    await test.step("An empty team reads No care team", async () => {
      await openEncounter(page, encounter);
      await expect(
        card.getByText("No care team", { exact: true }),
      ).toBeVisible();
    });

    await test.step("Three members show, the first one as Primary", async () => {
      await setCareTeam(encounter.encounterId, members);
      await page.reload();
      for (const member of [first, second, third]) {
        await expect(
          card.getByText(member.name, { exact: true }),
        ).toBeVisible();
        await expect(
          card.getByText(member.role.display, { exact: true }),
        ).toBeVisible();
      }
      await expect(card.getByText(fourth.name, { exact: true })).toHaveCount(0);
      await expect(card).toHaveText(
        inOrder(first.name, "Primary", second.name, third.name, "+1 Members"),
      );
      await expect(card.getByText("Primary", { exact: true })).toHaveCount(1);
    });

    await test.step("+1 Members shows the fourth; Show less hides it", async () => {
      await card.getByRole("button", { name: "+1 Members" }).click();
      await expect(card.getByText(fourth.name, { exact: true })).toBeVisible();
      await expect(card).toHaveText(
        inOrder(first.name, second.name, third.name, fourth.name, "Show less"),
      );
      await card.getByRole("button", { name: "Show less" }).click();
      await expect(card.getByText(fourth.name, { exact: true })).toHaveCount(0);
      await expect(
        card.getByRole("button", { name: "+1 Members" }),
      ).toBeVisible();
    });
  });

  test("the primary member shows on the encounter card and in the list", async ({
    page,
  }) => {
    const encounter = await createLifecycleEncounter({ encounterClass: "imp" });
    const [primary, other] = await careTeamMembers(2);
    await setCareTeam(encounter.encounterId, [primary, other]);
    const { patient } = await getEncounter(encounter.encounterId);

    await test.step("The card names the primary member only", async () => {
      await page.goto(listUrl(encounter.facilityId, encounter.patientId));
      await page.getByRole("tab", { name: "Cards", exact: true }).click();
      await expect(cards(page)).toHaveCount(1);
      const card = cards(page).first();
      await expect(card).toContainText(patient.name);
      await expect(card.getByText(primary.name, { exact: true })).toBeVisible();
      await expect(card.getByText(other.name)).toHaveCount(0);
      await expect(card.getByText("No practitioner")).toHaveCount(0);
    });

    await test.step("The Practitioner column of the list names it too", async () => {
      await page.getByRole("tab", { name: "List", exact: true }).click();
      await expect(rows(page)).toHaveCount(1);
      const row = rows(page).first();
      await expect(
        row.getByText(primary.name, { exact: true }).filter({ visible: true }),
      ).toBeVisible();
      await expect(row.getByText(other.name)).toHaveCount(0);
    });
  });

  test.describe("on a narrow screen", () => {
    test.use({ viewport: { width: 1024, height: 900 } });

    test("the Care Team line shows two members, then all of them", async ({
      page,
    }) => {
      const encounter = await createLifecycleEncounter();
      const members = await careTeamMembers(4);
      const [first, second, third, fourth] = members;
      await setCareTeam(encounter.encounterId, members);
      await openEncounter(page, encounter);

      // The Overview also renders a hidden copy of the side panel.
      const line = page
        .getByText("Care Team:", { exact: true })
        .locator("..")
        .filter({ visible: true });
      await expect(line).toBeVisible();
      await expect(line).toHaveText(
        inOrder(first.name, first.role.display, second.name, "+2 More"),
      );
      await expect(line.getByText(third.name)).toHaveCount(0);

      await line.getByRole("button", { name: "+2 More" }).click();
      await expect(line).toHaveText(
        inOrder(first.name, second.name, third.name, fourth.name, "Show less"),
      );

      await line.getByRole("button", { name: "Show less" }).click();
      await expect(line.getByText(third.name)).toHaveCount(0);
      await expect(line.getByRole("button", { name: "+2 More" })).toBeVisible();
    });
  });
});
