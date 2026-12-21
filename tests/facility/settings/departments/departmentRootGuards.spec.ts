import { expect, test } from "@playwright/test";
import { createFacility } from "tests/helper/facilitySeed";
import { facilityRootOrganizationId } from "tests/helper/roleUser";
import { expectToast } from "tests/helper/ui";

import {
  departmentRow,
  departmentsUrl,
  memberCard,
  openEditUserRole,
  rowActionButtons,
} from "./departmentPage";

// The root department ("Administration") of a facility: Care creates it with
// the facility, and keeps it. The flows "Edit a department or team" and
// "Delete a department or team" exclude it, and "Add users to a department"
// says Care blocks removing its last member. Each test uses a facility it
// creates, whose only member is its creator, the admin (Facility Admin).

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Root department guards", () => {
  test("Administration cannot be edited, deleted or left without members", async ({
    page,
    request,
  }) => {
    const facility = await createFacility(request);
    const rootId = await facilityRootOrganizationId(facility.id);

    await test.step("Administration is the only department, without Edit or Delete", async () => {
      await page.goto(departmentsUrl(facility.id));
      const row = departmentRow(page, "Administration");
      await expect(row.getByRole("cell").nth(1)).toHaveText("Root");
      await expect(page.getByRole("row")).toHaveCount(2); // header + Administration
      await expect(rowActionButtons(row)).toHaveCount(0);
    });

    await test.step("Its Users tab lists the creator as Facility Admin", async () => {
      await departmentRow(page, "Administration").click();
      await expect(
        page.getByRole("heading", { name: "Administration", exact: true }),
      ).toBeVisible();
      await page.getByRole("tab", { name: "Users" }).click();
      await expect(page).toHaveURL(
        new RegExp(`${departmentsUrl(facility.id, rootId, "users")}$`),
      );
      await expect(
        memberCard(page, "admin").getByText("Facility Admin", { exact: true }),
      ).toBeVisible();
    });

    await test.step("Removing the last member is refused", async () => {
      const sheet = await openEditUserRole(page, "admin");
      await sheet.getByRole("button", { name: "Remove User" }).click();
      const confirm = page.getByRole("alertdialog", {
        name: "Remove User from Organization",
      });
      await expect(confirm).toContainText(
        "Are you sure you want to remove Admin User from this organization? This action cannot be undone.",
      );
      await confirm.getByRole("button", { name: "Remove" }).click();
      await expectToast(
        page,
        "Cannot delete the last user from the root organization",
      );
      await expect(
        page.getByText("User removed from organization successfully"),
      ).toHaveCount(0);
    });

    await test.step("The member is still there after a reload", async () => {
      await page.reload();
      await expect(
        memberCard(page, "admin").getByText("Facility Admin", { exact: true }),
      ).toBeVisible();
      await expect(page.getByText("No Users Found")).toHaveCount(0);
    });
  });
});
