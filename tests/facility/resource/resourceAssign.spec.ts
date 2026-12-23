import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import { createFacility } from "tests/helper/facilitySeed";
import { createRoleUser } from "tests/helper/roleUser";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

import {
  createResourceRequest,
  detailCard,
  facilityPicker,
  formField,
  pickCareFacility,
  resourceCard,
  resourcePaths,
} from "./resourceSetup";

test.use({ storageState: "tests/.auth/user.json" });

// Assign a resource request
// (flows/facility/resource-request/assign-resource-request.mdx).

const assignedTo = (page: Page) =>
  formField(page, "Assigned to").getByRole("combobox");

test("reassigns a request to another facility and one of its users", async ({
  page,
  request,
}) => {
  const paths = resourcePaths(getFacilityId());
  const suffix = faker.string.alphanumeric(8);
  const firstFacility = await createFacility(request, {
    name: `E2E Assign A ${suffix}`,
    isPublic: true,
  });
  const secondFacility = await createFacility(request, {
    name: `E2E Assign B ${suffix}`,
    isPublic: true,
  });
  const firstUser = await createRoleUser({
    role: "Staff",
    facilityId: firstFacility.id,
    firstName: "Assignee",
    lastName: `First${suffix}`,
  });
  const secondUser = await createRoleUser({
    role: "Staff",
    facilityId: secondFacility.id,
    firstName: "Assignee",
    lastName: `Second${suffix}`,
  });
  const firstName = `${firstUser.firstName} ${firstUser.lastName}`;
  const secondName = `${secondUser.firstName} ${secondUser.lastName}`;
  const created = await createResourceRequest({
    title: `Assign request ${suffix}`,
    assignedFacilityId: firstFacility.id,
    assignedTo: firstUser.id,
  });

  await test.step("The Update form shows the saved facility and assignee", async () => {
    await page.goto(paths.details(created.id));
    await page.getByRole("link", { name: "Update Status" }).click();
    await expect(
      page.getByRole("heading", { name: "Update Resource Request" }),
    ).toBeVisible();
    await expect(facilityPicker(page)).toHaveText(firstFacility.name);
    await expect(assignedTo(page)).toContainText(firstName);
    await expect(page.getByRole("button", { name: "Submit" })).toBeDisabled();
  });

  await test.step("A new facility clears Assigned to", async () => {
    await pickCareFacility(page, secondFacility.name);
    await expect(assignedTo(page)).toHaveText("Search users...");
  });

  await test.step("Assigned to lists only the new facility's members", async () => {
    await assignedTo(page).click();
    const search = page.getByRole("combobox", { name: "Search", exact: true });
    await search.fill(firstUser.lastName);
    await expect(page.getByText("No Users Found")).toBeVisible();
    await search.fill(secondUser.lastName);
    await page.getByRole("option", { name: new RegExp(secondName) }).click();
    await expect(assignedTo(page)).toContainText(secondName);
  });

  await test.step("Submit saves the new facility", async () => {
    await page.getByRole("button", { name: "Submit" }).click();
    await expectToast(page, "Resource updated successfully");
    await expect(page).toHaveURL(paths.details(created.id));
    await expect(
      detailCard(page, "Facility assigned").getByText(secondFacility.name),
    ).toBeVisible();
    await expect(page.getByText(firstFacility.name)).toHaveCount(0);
  });

  await test.step("The new facility lists it under Incoming", async () => {
    await page.goto(
      resourcePaths(secondFacility.id).list({
        incoming: "true",
        title: created.title,
      }),
    );
    await expect(resourceCard(page, created.title)).toBeVisible();
    await page.goto(
      resourcePaths(firstFacility.id).list({
        incoming: "true",
        title: created.title,
      }),
    );
    await expect(page.getByText("No resources found")).toBeVisible();
  });

  await test.step("The Update form shows the new assignee", async () => {
    await page.goto(paths.update(created.id));
    await expect(facilityPicker(page)).toHaveText(secondFacility.name);
    await expect(assignedTo(page)).toContainText(secondName);
  });
});
