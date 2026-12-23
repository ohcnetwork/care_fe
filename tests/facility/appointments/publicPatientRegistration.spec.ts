import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import { getFieldErrorMessage } from "tests/helper/error";
import { getAdminUserId, signInAsPatientApi } from "tests/helper/scheduling";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: { cookies: [], origins: [] } });

test.describe("Public patient registration form", () => {
  test("should reject whitespace-only input in required text fields", async ({
    page,
    request,
  }) => {
    const facilityId = getFacilityId();

    await test.step("Sign in as a patient", async () => {
      await signInAsPatientApi(page, request);
    });

    const staffId = await getAdminUserId(request);
    const search = new URLSearchParams({
      slotId: faker.string.uuid(),
      reason: faker.lorem.words(2),
    }).toString();

    await page.goto(
      `/facility/${facilityId}/appointments/${staffId}/patient-registration?${search}`,
    );

    const whitespace = "   ";
    const fields = [
      page.getByRole("textbox", { name: "Patient Name *" }),
      page.getByRole("textbox", {
        name: "Current Address and Route to Home *",
      }),
    ];

    for (const field of fields) {
      await field.fill(whitespace);
    }

    await page.getByRole("button", { name: "Register Patient" }).click();

    for (const field of fields) {
      const errorMessage = getFieldErrorMessage(field);
      await expect(errorMessage).toBeVisible();
      await expect(errorMessage).toHaveText("This field is required");
    }
  });
});
