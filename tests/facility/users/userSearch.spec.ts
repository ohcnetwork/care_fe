import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import { parsePhoneNumberWithError } from "libphonenumber-js";
import { createDepartment } from "tests/helper/facilitySeed";
import {
  createOrganization,
  createUserViaApi,
  roleIdByName,
} from "tests/helper/governanceApi";
import { setFacilityOrganizationRole } from "tests/helper/roleUser";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

/** A name no other user has, so a search finds only the seeded user. */
function uniqueName(prefix: string) {
  return `${prefix}${faker.string.alpha({ length: 8, casing: "lower" })}`;
}

function userCard(page: Page, username: string) {
  return page.locator('[data-slot="card"]').filter({ hasText: username });
}

function waitForSearch(page: Page, path: string, param: string, value: string) {
  return page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === path &&
      new URL(response.url()).searchParams.get(param) === value,
  );
}

test.describe("Search for a user", () => {
  test("finds department members by first or last name and shows up to two responsibilities", async ({
    page,
    request,
  }) => {
    const facilityId = getFacilityId();
    const department = await createDepartment(request, facilityId);
    const memberRole = await roleIdByName("Member", "ROLE_ORG");
    const responsibilities = await Promise.all(
      [1, 2, 3].map(() => createOrganization({ org_type: "role" })),
    );
    const user = await createUserViaApi({
      usernamePrefix: "e2e-search",
      firstName: uniqueName("Searchfirst"),
      lastName: uniqueName("Searchlast"),
      roleOrgs: responsibilities.map((responsibility) => ({
        organization: responsibility.id,
        role: memberRole,
      })),
    });
    const other = await createUserViaApi({ usernamePrefix: "e2e-search" });
    await setFacilityOrganizationRole({
      userId: user.id,
      role: "Nurse",
      facilityId,
      organizationId: department.id,
    });
    await setFacilityOrganizationRole({
      userId: other.id,
      role: "Staff",
      facilityId,
      organizationId: department.id,
    });
    const usersPath = `/api/v1/facility/${facilityId}/organizations/${department.id}/users/`;
    const search = page.getByPlaceholder("Search by username");

    await test.step("The department lists both members", async () => {
      await page.goto(
        `/facility/${facilityId}/settings/departments/${department.id}/users`,
      );
      await expect(userCard(page, user.username)).toBeVisible();
      await expect(userCard(page, other.username)).toBeVisible();
    });

    await test.step("A first name finds only that member, with the role and responsibilities", async () => {
      const results = waitForSearch(
        page,
        usersPath,
        "search_text",
        user.firstName,
      );
      await search.fill(user.firstName);
      await results;
      await expect(userCard(page, other.username)).toHaveCount(0);
      const card = userCard(page, user.username);
      await expect(card).toHaveCount(1);
      await expect(card).toContainText("Nurse");
      await expect(card).toContainText("Never Logged In");

      const list = card.getByRole("list", {
        name: "Responsibility Assignments",
        exact: true,
      });
      await expect(list.getByRole("listitem")).toHaveCount(3);
      // Two of the three responsibilities show as badges; "+1 More" stands for the third.
      let visibleCount = 0;
      for (const responsibility of responsibilities) {
        visibleCount += await list
          .getByText(responsibility.name, { exact: true })
          .count();
      }
      expect(visibleCount).toBe(2);
      const more = list.getByRole("link", { name: "+1 More", exact: true });
      await expect(more).toBeVisible();
      await more.click();
      await expect(page).toHaveURL(
        new RegExp(`/facility/${facilityId}/users/${user.username}`),
      );
      await expect(
        page.getByRole("region", { name: "Personal Information", exact: true }),
      ).toContainText(user.firstName);
    });

    await test.step("A last name finds the member too", async () => {
      await page.goto(
        `/facility/${facilityId}/settings/departments/${department.id}/users`,
      );
      const results = waitForSearch(
        page,
        usersPath,
        "search_text",
        user.lastName,
      );
      await search.fill(user.lastName);
      await results;
      await expect(userCard(page, user.username)).toHaveCount(1);
      await expect(userCard(page, other.username)).toHaveCount(0);
    });

    await test.step("A name that matches nobody shows No Users Found", async () => {
      const nobody = uniqueName("Nobody");
      const results = waitForSearch(page, usersPath, "search_text", nobody);
      await search.fill(nobody);
      await results;
      await expect(
        page.getByText("No Users Found", { exact: true }),
      ).toBeVisible();
      await expect(userCard(page, user.username)).toHaveCount(0);
    });
  });

  test("the facility users page searches by username and switches between card and list views", async ({
    page,
    request,
  }) => {
    const facilityId = getFacilityId();
    const department = await createDepartment(request, facilityId);
    const user = await createUserViaApi({ usernamePrefix: "e2e-facuser" });
    await setFacilityOrganizationRole({
      userId: user.id,
      role: "Staff",
      facilityId,
      organizationId: department.id,
    });
    // Care shows phone numbers in the international format.
    const shownPhone = parsePhoneNumberWithError(
      user.phoneNumber,
    ).formatInternational();
    const usersPath = `/api/v1/facility/${facilityId}/users/`;
    const cardTab = page.getByRole("tab", { name: "Card", exact: true });
    const listTab = page.getByRole("tab", { name: "List", exact: true });

    await test.step("A username search shows the user's card", async () => {
      await page.goto(`/facility/${facilityId}/users`);
      await expect(
        page.getByRole("heading", { name: "Users Management", exact: true }),
      ).toBeVisible();
      await expect(cardTab).toHaveAttribute("aria-selected", "true");
      const results = waitForSearch(page, usersPath, "username", user.username);
      await page.getByPlaceholder("Search by username").fill(user.username);
      await results;
      const card = userCard(page, user.username);
      await expect(card).toHaveCount(1);
      await expect(card).toContainText(`${user.firstName} ${user.lastName}`);
      await expect(card).toContainText("Never Logged In");
      await expect(
        card.getByRole("link", { name: "See Details", exact: true }),
      ).toBeVisible();
    });

    await test.step("List shows the same user in a table", async () => {
      await listTab.click();
      await expect(listTab).toHaveAttribute("aria-selected", "true");
      const table = page.getByRole("table");
      for (const header of ["Name", "Status", "Contact Number"]) {
        await expect(
          table.getByRole("columnheader", { name: header, exact: true }),
        ).toBeVisible();
      }
      const row = table.getByRole("row").filter({ hasText: user.username });
      await expect(row).toHaveCount(1);
      await expect(row).toContainText(shownPhone);
      await expect(row).toContainText("Never Logged In");
      await expect(
        row.getByRole("link", { name: "See Details", exact: true }),
      ).toBeVisible();
      await expect(userCard(page, user.username)).toHaveCount(0);
    });

    await test.step("The chosen view stays after a reload", async () => {
      await page.reload();
      await expect(listTab).toHaveAttribute("aria-selected", "true");
      await expect(
        page.getByRole("row").filter({ hasText: user.username }),
      ).toHaveCount(1);
    });

    await test.step("Card switches back to cards", async () => {
      await cardTab.click();
      await expect(cardTab).toHaveAttribute("aria-selected", "true");
      await expect(userCard(page, user.username)).toHaveCount(1);
      await expect(page.getByRole("table")).toHaveCount(0);
    });
  });
});
