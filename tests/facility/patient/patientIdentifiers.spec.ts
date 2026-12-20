import { faker } from "@faker-js/faker";
import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  additionalDetailsSection,
  basicsSection,
  escapeRegExp,
  fieldError,
  fillAdditionalDetails,
  fillBasicInfo,
  fillDateOfBirth,
  generatePatientData,
  nameInput,
  registerButton,
  submitRegistration,
  updateButton,
} from "tests/helper/patientForm";
import {
  createIdentifierConfig,
  createSeededPatient,
  getPatient,
  type IdentifierConfig,
  type SeededPatient,
  setIdentifierConfigStatus,
} from "tests/helper/patientSeed";
import { guardRoute } from "tests/helper/route";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

// Stop route handlers before the page closes. "wait" would hang on a route a
// handler leaves unanswered on purpose, so errors after the test are ignored.
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

/**
 * Deployment-wide identifiers show on every registration form, in every
 * facility, so the configs here are never required for real: the required
 * one stays a draft and is added to this page's facility response only, and
 * the others are optional and active only in the tests that use them. Each
 * is set inactive when the spec ends.
 */
test.describe("Manage a patient's identifiers", () => {
  test.describe.configure({ mode: "serial" });

  let facilityId: string;
  let requiredConfig: IdentifierConfig;
  let uniqueConfig: IdentifierConfig;
  let generatedConfig: IdentifierConfig;
  const generatedPrefix = `G${faker.string.alphanumeric(6).toUpperCase()}`;

  test.beforeAll(async () => {
    facilityId = getFacilityId();
    requiredConfig = await createIdentifierConfig({
      display: `E2E Required ID ${faker.string.alphanumeric(6)}`,
      description: "Required identifier for the E2E spec",
      status: "draft",
      required: true,
    });
    uniqueConfig = await createIdentifierConfig({
      display: `E2E Card ${faker.string.alphanumeric(6)}`,
      description: "Six digits, unique",
      status: "draft",
      unique: true,
      regex: "^\\d{6}$",
    });
    generatedConfig = await createIdentifierConfig({
      display: `E2E Generated ${faker.string.alphanumeric(6)}`,
      description: "Generated on registration",
      status: "draft",
      defaultValue: `f'${generatedPrefix}-{patient_count}'`,
    });
  });

  // Active only in the tests that use it (they make it active first).
  test.afterEach(async () => {
    if (uniqueConfig) await setIdentifierConfigStatus(uniqueConfig, "draft");
  });

  test.afterAll(async () => {
    for (const config of [requiredConfig, uniqueConfig, generatedConfig]) {
      if (config) await setIdentifierConfigStatus(config, "inactive");
    }
  });

  /** Makes the draft required config a required identifier on this page. */
  async function offerRequiredIdentifier(page: Page) {
    await page.route(
      `**/api/v1/facility/${facilityId}/`,
      guardRoute(async (route) => {
        if (route.request().method() !== "GET") return route.fallback();
        const response = await route.fetch();
        const facility = await response.json();
        facility.patient_instance_identifier_configs = [
          ...facility.patient_instance_identifier_configs,
          { ...requiredConfig, status: "active" },
        ];
        await route.fulfill({ response, json: facility });
      }),
    );
  }

  async function openRegistration(page: Page) {
    await page.goto(`/facility/${facilityId}/patient/create`);
    await expect(
      page.getByRole("heading", { name: "Register New Patient" }),
    ).toBeVisible();
  }

  async function fillPatient(page: Page) {
    const data = generatePatientData();
    await fillBasicInfo(page, data);
    await fillDateOfBirth(page, data.dateOfBirth);
    await fillAdditionalDetails(page, data);
    return data;
  }

  async function openProfile(page: Page, patientId: string) {
    await page.goto(`/facility/${facilityId}/patient/${patientId}/demography`);
    await expect(
      page.getByRole("heading", { name: "Identifiers" }),
    ).toBeVisible();
  }

  async function openUpdateForm(page: Page, patient: SeededPatient) {
    await page.goto(`/facility/${facilityId}/patient/${patient.id}/update`);
    await expect(
      page.getByRole("heading", { name: "Update Patient Details" }),
    ).toBeVisible();
    // The form fills in the patient once loaded: edit it after that, or the
    // edit is replaced and Update stays disabled.
    await expect(nameInput(page)).toHaveValue(patient.name);
  }

  const identifiersSection = (page: Page) => page.locator("#identifiers");

  /** The identifier field, found by the identifier's name. */
  const identifierInput = (scope: Page | Locator, name: string) =>
    scope.getByRole("textbox", { name: new RegExp(`^${escapeRegExp(name)}`) });

  /** The patient's value for the identifier, read through the API. */
  const identifierValue = (config: IdentifierConfig, patient: SeededPatient) =>
    patient.instance_identifiers.find((item) => item.config.id === config.id)
      ?.value;

  test("a required identifier blocks registration until it is filled", async ({
    page,
  }) => {
    const value = faker.string.alphanumeric(10).toUpperCase();
    const display = requiredConfig.config.display;
    await offerRequiredIdentifier(page);
    await openRegistration(page);

    await test.step("The field is in Patient Basics, with its description", async () => {
      const field = identifierInput(basicsSection(page), display);
      await expect(field).toBeVisible();
      await expect(field).toHaveAccessibleName(`${display} *`);
      await expect(
        basicsSection(page).getByText(requiredConfig.config.description),
      ).toBeVisible();
    });

    await test.step("Saving without it shows This field is required", async () => {
      await fillPatient(page);
      await registerButton(page).click();
      await expect(fieldError(page, display)).toHaveText(
        "This field is required",
      );
      await expect(page).toHaveURL(/\/patient\/create$/);
      await expect(
        page.getByText("Patient Registered Successfully"),
      ).toHaveCount(0);
    });

    const patientId =
      await test.step("Filling it registers the patient", async () => {
        await identifierInput(page, display).fill(value);
        return submitRegistration(page);
      });

    await test.step("The profile lists the identifier", async () => {
      await openProfile(page, patientId);
      await expect(identifiersSection(page)).toContainText(
        `${display}${value}`,
      );
    });
  });

  test("a required identifier cannot be cleared on the update form", async ({
    page,
  }) => {
    const value = faker.string.alphanumeric(10).toUpperCase();
    const display = requiredConfig.config.display;
    const patient = await createSeededPatient({
      identifiers: [{ config: requiredConfig.id, value }],
    });
    await offerRequiredIdentifier(page);
    await openUpdateForm(page, patient);

    const field = identifierInput(basicsSection(page), display);
    await expect(field).toHaveValue(value);
    await field.clear();
    await updateButton(page).click();

    await expect(fieldError(page, display)).toHaveText(
      "This field is required",
    );
    await expect(page).toHaveURL(/\/update$/);
    expect(identifierValue(requiredConfig, await getPatient(patient.id))).toBe(
      value,
    );
  });

  test("an optional identifier is saved and shown on the profile", async ({
    page,
  }) => {
    const value = faker.string.numeric(6);
    const display = uniqueConfig.config.display;
    await setIdentifierConfigStatus(uniqueConfig, "active");
    await openRegistration(page);

    await test.step("The field is in Additional Details, not required", async () => {
      await expect(identifierInput(basicsSection(page), display)).toHaveCount(
        0,
      );
      const field = identifierInput(additionalDetailsSection(page), display);
      await expect(field).toBeVisible();
      await expect(field).toHaveAccessibleName(display);
      await expect(
        additionalDetailsSection(page).getByText(
          uniqueConfig.config.description,
        ),
      ).toBeVisible();
    });

    const patientId = await test.step("Register with a value", async () => {
      await fillPatient(page);
      await identifierInput(page, display).fill(value);
      return submitRegistration(page);
    });

    await test.step("The profile and its header show the identifier", async () => {
      await openProfile(page, patientId);
      await expect(identifiersSection(page)).toContainText(
        `${display}${value}`,
      );
      await expect(
        page.getByText(`${display}:`, { exact: true }).locator(".."),
      ).toContainText(value);
    });
  });

  test("registration refuses a duplicate or malformed identifier", async ({
    page,
  }) => {
    const value = faker.string.numeric(6);
    const { display, system } = uniqueConfig.config;
    await setIdentifierConfigStatus(uniqueConfig, "active");
    await createSeededPatient({
      identifiers: [{ config: uniqueConfig.id, value }],
    });
    await openRegistration(page);
    const data = await fillPatient(page);

    await test.step("A value that another patient has", async () => {
      await identifierInput(page, display).fill(value);
      await registerButton(page).click();
      await expectToast(page, `Identifier config ${system} is not unique`);
    });

    await test.step("A value in the wrong format", async () => {
      await identifierInput(page, display).fill("12ab34");
      await registerButton(page).click();
      await expectToast(page, `Identifier config ${system} is not valid`);
    });

    await test.step("Nothing was registered", async () => {
      await expect(page).toHaveURL(/\/patient\/create$/);
      await expect(nameInput(page)).toHaveValue(data.name);
      await expect(
        page.getByText("Patient Registered Successfully"),
      ).toHaveCount(0);
    });
  });

  test("the update form checks the value, and clearing it removes the identifier", async ({
    page,
  }) => {
    const value = faker.string.numeric(6);
    const { display, system } = uniqueConfig.config;
    await setIdentifierConfigStatus(uniqueConfig, "active");
    const holder = await createSeededPatient({
      identifiers: [{ config: uniqueConfig.id, value }],
    });
    const other = await createSeededPatient();

    await test.step("Another patient's value is refused", async () => {
      await openUpdateForm(page, other);
      const field = identifierInput(additionalDetailsSection(page), display);
      await expect(field).toHaveValue("");
      await field.fill(value);
      await updateButton(page).click();
      await expectToast(page, `Identifier config ${system} is not unique`);
    });

    await test.step("A value in the wrong format is refused", async () => {
      await identifierInput(page, display).fill("12ab34");
      await updateButton(page).click();
      await expectToast(page, `Identifier config ${system} is not valid`);
      await expect(page).toHaveURL(/\/update$/);
      expect(
        identifierValue(uniqueConfig, await getPatient(other.id)),
      ).toBeUndefined();
    });

    await test.step("Clearing the field removes the identifier", async () => {
      await openProfile(page, holder.id);
      await expect(identifiersSection(page)).toContainText(
        `${display}${value}`,
      );
      await page
        .locator("#general-info")
        .getByRole("button", { name: "Edit" })
        .click();
      const field = identifierInput(additionalDetailsSection(page), display);
      await expect(field).toHaveValue(value);
      await field.clear();
      await updateButton(page).click();
      await expectToast(page, "Patient Updated Successfully");
      await expect(page).toHaveURL(/\/demography$/);
      await expect(identifiersSection(page)).not.toContainText(display);
      expect(
        identifierValue(uniqueConfig, await getPatient(holder.id)),
      ).toBeUndefined();
    });
  });

  test("a generated identifier is filled on registration only", async ({
    page,
  }) => {
    const display = generatedConfig.config.display;
    const earlier = await createSeededPatient();
    // Active only for this test: every patient registered meanwhile gets it.
    await setIdentifierConfigStatus(generatedConfig, "active");
    try {
      await openRegistration(page);

      await test.step("The field cannot be typed in", async () => {
        // Found by its name: a generated identifier another spec makes active
        // meanwhile has the same placeholder.
        const field = identifierInput(additionalDetailsSection(page), display);
        await expect(field).toHaveAccessibleName(display);
        await expect(field).toHaveAttribute(
          "placeholder",
          "Auto-generated on Save",
        );
        await expect(field).toBeDisabled();
      });

      const patientId = await test.step("Care fills it on save", async () => {
        await fillPatient(page);
        return submitRegistration(page);
      });

      await test.step("The profile shows the generated value", async () => {
        await openProfile(page, patientId);
        await expect(identifiersSection(page)).toContainText(
          new RegExp(`${display}${generatedPrefix}-\\d+`),
        );
      });

      await test.step("Updating an earlier patient does not fill it", async () => {
        await openUpdateForm(page, earlier);
        await nameInput(page).fill(`${earlier.name} B`);
        await updateButton(page).click();
        await expectToast(page, "Patient Updated Successfully");
        expect(
          identifierValue(generatedConfig, await getPatient(earlier.id)),
        ).toBeUndefined();
      });
    } finally {
      await setIdentifierConfigStatus(generatedConfig, "draft");
    }
  });
});
