import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import {
  detailCard,
  detailValue,
  pickCareFacility,
  pickFormOption,
  resourcePaths,
} from "tests/facility/resource/resourceSetup";
import { createFacility } from "tests/helper/facilitySeed";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import { apiRequest } from "tests/helper/roleUser";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

// Create a resource request from the patient's Requests tab
// (flows/facility/resource-request/create-resource-request.mdx).

test.describe("Resource Request Creation", () => {
  let facilityId: string;
  let patientId: string;

  test.beforeEach(async () => {
    // A patient of this test's own, not the first encounter in a shared list
    // that parallel tests keep changing.
    facilityId = getFacilityId();
    ({ patientId } = await createQuestionnaireEncounter(facilityId));
  });

  test("creates a request from the patient's Requests tab, which then lists it", async ({
    page,
    request,
  }) => {
    const suffix = faker.string.alphanumeric(8);
    const title = `Resource ${suffix}`;
    const reason = faker.lorem.sentence();
    const phoneNumber = `${faker.helpers.arrayElement([7, 8, 9])}${faker.string.numeric(9)}`;
    const careFacility = await createFacility(request, {
      name: `E2E Patient Support ${suffix}`,
      isPublic: true,
    });
    const patient = await apiRequest<{ name: string }>(
      `/api/v1/patient/${patientId}/`,
    );
    let requestId = "";

    await test.step("The new patient's Requests tab is empty", async () => {
      await page.goto(`/facility/${facilityId}/patient/${patientId}`);
      await page.getByRole("tab", { name: "Requests" }).click();
      await expect(page.getByRole("tab", { name: "Requests" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect(
        page.getByRole("heading", { level: 2, name: "Requests", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText("No requests found", { exact: true }),
      ).toBeVisible();
    });

    await test.step("Create Request opens the form linked to the patient", async () => {
      await page.getByRole("link", { name: "Create Request" }).click();
      await expect(page).toHaveURL(
        `${resourcePaths(facilityId).new}?related_patient=${patientId}`,
      );
      await expect(
        page.getByRole("link", { name: /Linked Patient:/ }),
      ).toContainText(patient.name);
    });

    await test.step("Fill and submit the form", async () => {
      await pickCareFacility(page, careFacility.name);
      await pickFormOption(page, /^Category/, "Medicines");
      await page.getByRole("textbox", { name: /^Request Title/ }).fill(title);
      await page
        .getByRole("textbox", { name: /^Reason for Request/ })
        .fill(reason);
      await page
        .getByRole("textbox", { name: /^Name of Contact Person at Facility/ })
        .fill(faker.person.fullName());
      await page
        .getByRole("textbox", { name: /^Contact Person Number/ })
        .fill(phoneNumber);
      await page.getByRole("button", { name: "Submit" }).click();
      await expectToast(page, "Request created successfully");
      await expect(page).toHaveURL(
        new RegExp(`/facility/${facilityId}/resource/[0-9a-f-]{36}$`),
      );
      requestId = new URL(page.url()).pathname.split("/").at(-1)!;
    });

    await test.step("Request Details shows the request and the linked patient", async () => {
      await expect(page.getByText(title, { exact: true })).toBeVisible();
      await expect(detailValue(page, "Status")).toContainText("Pending");
      await expect(page.getByText("Regular", { exact: true })).toBeVisible();
      await expect(page.getByText("Linked Patient Details")).toBeVisible();
      await expect(
        page.getByText(patient.name, { exact: true }).first(),
      ).toBeVisible();
      await expect(
        detailCard(page, "Facility assigned").getByText(careFacility.name),
      ).toBeVisible();
    });

    await test.step("The patient's Requests tab lists it", async () => {
      await page.goto(
        `/facility/${facilityId}/patient/${patientId}/resource_requests`,
      );
      const row = page.getByRole("row").filter({ hasText: title });
      await expect(row).toHaveCount(1);
      await expect(row.getByRole("cell").nth(0)).toHaveText("Medicines");
      await expect(row.getByRole("cell").nth(2)).toHaveText("Pending");
      await expect(
        page.getByText("No requests found", { exact: true }),
      ).toHaveCount(0);
      await row.getByRole("link", { name: "View" }).click();
      await expect(page).toHaveURL(
        resourcePaths(facilityId).details(requestId),
      );
      await expect(page.getByText(title, { exact: true })).toBeVisible();
    });
  });
});
