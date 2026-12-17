import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import { departmentTrigger } from "tests/helper/departmentSelect";
import { createDepartment, createFacility } from "tests/helper/facilitySeed";
import { createRoleUser, type RoleUser } from "tests/helper/roleUser";

const DEPT_COUNT = 25; // > PAGE_LIMIT (20) to trigger infinite scroll
const DEPT_PREFIX = "ScrollTest";

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Department Selector Infinite Scroll", () => {
  // A facility of its own, with exactly DEPT_COUNT top-level departments and
  // one user: the fixture facility would gather 25 more departments in every
  // run, and its users list is other tests' to change.
  let facilityId: string;
  let user: RoleUser;

  test.beforeAll(async ({ request }) => {
    facilityId = (await createFacility(request)).id;
    for (let i = 0; i < DEPT_COUNT; i++) {
      await createDepartment(request, facilityId, {
        name: `${DEPT_PREFIX} ${faker.string.alphanumeric(6)}`,
        description: "Test department for infinite scroll",
      });
    }
    user = await createRoleUser({ role: "Doctor", facilityId });
  });

  test("dropdown loads first page and scrolling loads more", async ({
    page,
  }) => {
    await test.step("Navigate to a user's Departments tab", async () => {
      await page.goto(`/facility/${facilityId}/users/${user.username}`);
      await page.getByText("Departments", { exact: true }).click();
    });

    await test.step("Open Link Department sheet", async () => {
      // The picker in the sheet loads the first page of top-level departments
      // (offset=0) and "My departments" as it mounts. Both must settle before
      // the scroll step, whose listener matches any request with an offset.
      const firstPageLoaded = page.waitForResponse((resp) => {
        const url = new URL(resp.url());
        return (
          url.pathname.endsWith(`/facility/${facilityId}/organizations/`) &&
          url.searchParams.get("parent") === "" &&
          url.searchParams.get("offset") === "0" &&
          resp.status() === 200
        );
      });
      const myDepartmentsLoaded = page.waitForResponse((resp) =>
        resp.url().includes(`/facility/${facilityId}/organizations/mine/`),
      );
      await page.getByRole("button", { name: "Link Department" }).click();
      await expect(page.getByText("Link User to Department")).toBeVisible();
      await Promise.all([firstPageLoaded, myDepartmentsLoaded]);
    });

    await test.step("Open department dropdown", async () => {
      await departmentTrigger(page).click();
    });

    const items = page.getByRole("treeitem");

    await test.step("Verify first page of departments loads", async () => {
      await expect(items.first()).toBeVisible();
      const initialCount = await items.count();
      expect(initialCount).toBeGreaterThan(0);
    });

    await test.step("Scroll to bottom to trigger infinite scroll", async () => {
      const initialCount = await items.count();

      // Set up listener for the next-page API request before scrolling
      const nextPageRequest = page.waitForResponse(
        (resp) =>
          resp.url().includes("/organizations/") &&
          resp.url().includes("offset=") &&
          resp.status() === 200,
      );

      // Scroll the list to the bottom to trigger the sentinel
      const list = page.locator('[data-slot="tree-select-list"]');
      await list.evaluate((el) => {
        el.scrollTop = el.scrollHeight;
      });

      // Verify the paginated API request was fired
      await nextPageRequest;

      // Verify more items rendered from the response
      await expect(async () => {
        const newCount = await items.count();
        expect(newCount).toBeGreaterThan(initialCount);
      }).toPass();
    });
  });
});
