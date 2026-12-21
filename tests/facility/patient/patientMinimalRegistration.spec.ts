import { expect, type Page, test } from "@playwright/test";
import {
  addressInput,
  fillBasicInfo,
  fillDateOfBirth,
  generatePatientData,
  registerButton,
  submitRegistration,
} from "tests/helper/patientForm";
import { getPatient } from "tests/helper/patientSeed";
import { selectComboboxOption } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/staff.json" });

/**
 * Turns on minimal patient registration with at least 2 area levels through
 * runtime-env.js, as a deployment does, keeping its other values.
 */
async function useMinimalRegistration(page: Page) {
  await page.route("**/runtime-env.js", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      contentType: "text/javascript",
      body: `${await response.text()}
window.__CARE_RUNTIME_ENV__ = Object.assign({}, window.__CARE_RUNTIME_ENV__, {
  REACT_ENABLE_MINIMAL_PATIENT_REGISTRATION: "true",
  REACT_PATIENT_REG_MIN_GEO_ORG_LEVELS_REQUIRED: "2",
});`,
    });
  });
}

const successToast = (page: Page) =>
  page
    .locator("li[data-sonner-toast]")
    .getByText(/patient registered successfully/i);

test.describe("Minimal patient registration", () => {
  test("starts with optional details collapsed and registers with two area levels and no address", async ({
    page,
  }) => {
    await useMinimalRegistration(page);
    const data = generatePatientData();
    const detailsToggle = page.getByRole("button", {
      name: /Additional Details/,
    });
    const area = page.getByRole("region", { name: /Additional Details/ });

    await test.step("Additional Details (Optional) starts collapsed", async () => {
      await page.goto(`/facility/${getFacilityId()}/patient/create`);
      await expect(
        page.getByRole("heading", { name: "Register New Patient" }),
      ).toBeVisible();
      await expect(detailsToggle).toHaveText(
        "2: Additional Details (Optional)",
      );
      await expect(detailsToggle).toHaveAttribute("aria-expanded", "false");
      await expect(addressInput(page)).toBeHidden();
    });

    await test.step("Address is not marked required", async () => {
      await fillBasicInfo(page, data);
      await fillDateOfBirth(page, data.dateOfBirth);
      await detailsToggle.click();
      await expect(detailsToggle).toHaveAttribute("aria-expanded", "true");
      await expect(addressInput(page)).toBeVisible();
      await expect(
        area.locator('[data-slot="form-label"]', { hasText: /^Address$/ }),
      ).toHaveAttribute("aria-required", "false");
      await expect(addressInput(page)).toHaveValue("");
    });

    await test.step("Only the state is refused: at least 2 levels are needed", async () => {
      await selectComboboxOption(area.getByRole("combobox").first(), {
        name: "Kerala",
        exact: true,
      });
      await registerButton(page).click();
      await expect(
        page.getByText(
          "At least 2 levels geo-organization should be selected",
          { exact: true },
        ),
      ).toBeVisible();
      await expect(successToast(page)).toBeHidden();
      await expect(page).toHaveURL(/\/patient\/create$/);
    });

    await test.step("The state and its district register the patient without an address", async () => {
      await selectComboboxOption(area.getByRole("combobox").nth(1), {
        name: "Ernakulam",
        exact: true,
      });
      await expect(
        page.getByText(
          "At least 2 levels geo-organization should be selected",
          { exact: true },
        ),
      ).toBeHidden();
      const patientId = await submitRegistration(page);
      const saved = await getPatient(patientId);
      expect(saved.name).toBe(data.name);
      expect(saved.address ?? "").toBe("");
    });
  });
});
