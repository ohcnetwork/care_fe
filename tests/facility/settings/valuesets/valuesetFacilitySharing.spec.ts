import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import { departmentCards } from "tests/helper/departmentSelect";
import { createDepartment } from "tests/helper/facilitySeed";
import { createRoleUser, newSignedInPage } from "tests/helper/roleUser";
import { expectToast } from "tests/helper/ui";
import {
  createFacilityValueSet,
  facilityValueSetOrganizationNames,
  shareFacilityValueSet,
} from "tests/helper/valueSet";
import { getFacilityId } from "tests/support/facilityId";

import {
  noValueSetsFound,
  saveButton,
  saveStatus,
  searchValueSets,
  uniqueValueSet,
  valuesetsPath,
} from "./valuesetFacilityUi";

test.use({ storageState: "tests/.auth/user.json" });

const searchDepartments = (page: Page) =>
  page.getByRole("combobox", { name: "Search departments" });

test.describe("Share a facility value set with departments", () => {
  let facilityId: string;

  test.beforeEach(() => {
    facilityId = getFacilityId();
  });

  test("each department added or removed is saved at once, without Save", async ({
    page,
    request,
  }) => {
    const suffix = faker.string.alphanumeric(6);
    const first = await createDepartment(request, facilityId, {
      name: `VS Share A ${suffix}`,
    });
    const second = await createDepartment(request, facilityId, {
      name: `VS Share B ${suffix}`,
    });
    const { name, slug } = uniqueValueSet("E2E Shared VS");
    const id = await createFacilityValueSet({ facilityId, name, slug });

    /** Waits for the save that each department change sends. */
    const waitForSharing = () =>
      page.waitForResponse(
        (response) =>
          response
            .url()
            .endsWith(`/valueset/${id}/set_facility_organizations/`) &&
          response.request().method() === "POST",
      );
    const tick = async (department: string) => {
      await searchDepartments(page).fill(department);
      const saved = waitForSharing();
      await page
        .getByRole("checkbox", { name: department, exact: true })
        .click();
      expect((await saved).ok()).toBe(true);
      // Dismissing the toast would close the list (an outside click), so
      // only check that it shows, then wait it out: the next tick's toast is
      // then the only one.
      await expectToast(page, "Organizations updated");
      await expect(page.locator("li[data-sonner-toast]")).toHaveCount(0);
    };

    await test.step("The edit page shows the empty Departments with access field", async () => {
      await page.goto(`${valuesetsPath(facilityId)}/${id}/edit`);
      await expect(page.getByText("Departments with access")).toBeVisible();
      await expect(
        page.getByText(
          "Only members of these departments can see and use this value set. Until one is added, only superusers can.",
        ),
      ).toBeVisible();
      await expect(departmentCards(page)).toHaveCount(0);
      await expect(saveStatus(page)).toHaveText("No changes to save");
    });

    await test.step("Ticking two departments saves each one", async () => {
      await page.getByRole("button", { name: "Select Department" }).click();
      await tick(first.name);
      await tick(second.name);
      await page.getByRole("button", { name: "Done", exact: true }).click();
      await expect(searchDepartments(page)).toBeHidden();
      await expect(departmentCards(page)).toHaveCount(2);
      await expect(
        departmentCards(page).filter({ hasText: first.name }),
      ).toHaveCount(1);
      await expect(
        departmentCards(page).filter({ hasText: second.name }),
      ).toHaveCount(1);
      expect((await facilityValueSetOrganizationNames(id)).sort()).toEqual(
        [first.name, second.name].sort(),
      );
      // Department changes never touch the value set itself.
      await expect(saveStatus(page)).toHaveText("No changes to save");
      await expect(saveButton(page)).toBeDisabled();
    });

    await test.step("After a reload the departments are still listed", async () => {
      await page.reload();
      await expect(departmentCards(page)).toHaveCount(2);
    });

    await test.step("The remove button on a department saves at once", async () => {
      const saved = waitForSharing();
      await departmentCards(page)
        .filter({ hasText: first.name })
        .getByRole("button", { name: `Remove ${first.name}` })
        .click();
      expect((await saved).ok()).toBe(true);
      await expectToast(page, "Organizations updated");
      await expect(departmentCards(page)).toHaveCount(1);
      expect(await facilityValueSetOrganizationNames(id)).toEqual([
        second.name,
      ]);
      await page.reload();
      await expect(departmentCards(page)).toHaveCount(1);
      await expect(departmentCards(page)).toContainText(second.name);
    });

    await test.step("Clear all removes every department; the list then offers Close", async () => {
      await page.getByRole("button", { name: "Select Department" }).click();
      const saved = waitForSharing();
      await page.getByRole("button", { name: "Clear all" }).click();
      expect((await saved).ok()).toBe(true);
      await expectToast(page, "Organizations updated");
      await page.getByRole("button", { name: "Close", exact: true }).click();
      await expect(searchDepartments(page)).toBeHidden();
      await expect(departmentCards(page)).toHaveCount(0);
      expect(await facilityValueSetOrganizationNames(id)).toEqual([]);
    });
  });

  test("members of a shared department and of its parent department see the value set; others do not", async ({
    browser,
    request,
  }) => {
    const suffix = faker.string.alphanumeric(6);
    const parent = await createDepartment(request, facilityId, {
      name: `VS Parent ${suffix}`,
    });
    const child = await createDepartment(request, facilityId, {
      name: `VS Child ${suffix}`,
      parent: parent.id,
    });
    const parentMember = await createRoleUser({
      role: "Nurse",
      facilityOrganizationId: parent.id,
    });
    const childMember = await createRoleUser({
      role: "Nurse",
      facilityOrganizationId: child.id,
    });
    const { name, slug } = uniqueValueSet("E2E Department VS");
    const id = await createFacilityValueSet({ facilityId, name, slug });

    const member = async (user: typeof parentMember) => {
      const { context, page } = await newSignedInPage(browser, user);
      return { context, page };
    };
    const parentSession = await member(parentMember);
    const childSession = await member(childMember);

    /** Whether the member finds the value set under This facility. */
    const expectListed = async (page: Page, listed: boolean) => {
      await page.goto(valuesetsPath(facilityId));
      const row = await searchValueSets(page, name);
      if (listed) {
        await expect(row).toHaveCount(1);
        await expect(row.getByRole("link", { name: "View" })).toBeVisible();
      } else {
        await expect(noValueSetsFound(page)).toBeVisible();
      }
    };

    try {
      await test.step("Shared with the sub-department: its members and the parent's members see it", async () => {
        await shareFacilityValueSet(id, [child.id]);
        await expectListed(childSession.page, true);
        await expectListed(parentSession.page, true);
      });

      await test.step("Shared with the parent department only: the sub-department's members lose it", async () => {
        await shareFacilityValueSet(id, [parent.id]);
        await expectListed(parentSession.page, true);
        await expectListed(childSession.page, false);
      });

      await test.step("With no department left, the parent's members lose it too", async () => {
        await shareFacilityValueSet(id, []);
        await expectListed(parentSession.page, false);
        await parentSession.page.goto(
          `${valuesetsPath(facilityId)}/${id}/edit`,
        );
        await expectToast(parentSession.page, "Not Found");
      });
    } finally {
      await parentSession.context.close();
      await childSession.context.close();
    }
  });
});
