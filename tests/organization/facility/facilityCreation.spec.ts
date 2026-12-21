import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import {
  createFacility,
  governmentOrganizationIdByName,
} from "tests/helper/facilitySeed";
import { openFixtureGovernmentOrganization } from "tests/helper/organization";
import { createRoleUser, newSignedInPage } from "tests/helper/roleUser";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";

test.use({ storageState: "tests/.auth/user.json" });

/** The facility settings header shows the type as a badge on the line under the name heading. */
function facilityTypeLine(page: Page, facilityName: string) {
  return page
    .getByRole("heading", { name: facilityName, exact: true })
    .locator("xpath=following-sibling::div[1]")
    .locator('[data-slot="badge"]');
}

/**
 * Answer the location picker's OpenStreetMap search with one result for the
 * query, so the tests don't depend on the public Nominatim service (which can
 * be slow or rate limited on CI). Any other Nominatim request is aborted, so a
 * change to the picker's search URL fails the tests instead of falling back
 * to the live service.
 */
async function mockLocationSearch(page: Page) {
  await page.route("https://nominatim.openstreetmap.org/**", (route) => {
    const url = new URL(route.request().url());
    if (url.pathname !== "/search") return route.abort();
    const query = url.searchParams.get("q") ?? "";
    const place = query.charAt(0).toUpperCase() + query.slice(1);
    return route.fulfill({
      json: [
        { display_name: `${place}, Kerala, India`, lat: "9.98", lon: "76.28" },
      ],
    });
  });
}

/**
 * Picks the fixture district in the Add New Facility form's government
 * organization picker. The picker has one combobox per level and starts in
 * the state the facilities list belongs to; the district is the level below
 * it. Its option list drops down over the fields below it, so wait for the
 * list to close.
 */
async function pickFixtureDistrict(page: Page) {
  const levels = page
    .getByRole("dialog", { name: "Add New Facility" })
    .locator('[data-slot="form-item"]')
    .filter({ hasText: /^State/ })
    .getByRole("combobox");
  await expect(levels.first()).toHaveText("Kerala");
  await levels.nth(1).click();
  const districtList = page.getByRole("listbox");
  await districtList
    .getByRole("option", { name: "Ernakulam", exact: true })
    .click();
  await expect(districtList).toBeHidden();
  await expect(levels.nth(1)).toHaveText("Ernakulam");
}

/** Edit and delete live in the facility's Configurations menu. */
async function openConfigurationsItem(page: Page, item: string) {
  await page
    .getByRole("button", { name: "Configurations", exact: true })
    .click();
  await page.getByRole("menuitem", { name: item, exact: true }).click();
}

test.describe("Facility Creation", () => {
  const FACILITY_TYPES = [
    "Primary Health Centres",
    "Family Health Centres",
    "Community Health Centres",
    "Women and Child Health Centres",
    "Taluk Hospitals",
    "District Hospitals",
    "Govt Medical College Hospitals",
    "Govt Labs",
    "Private Labs",
    "TeleMedicine",
    "Private Hospital",
    "Autonomous healthcare facility",
    "Shifting Centre",
    "Request Approving Center",
    "Request Fulfilment Center",
    "Other",
    "Clinical Non Governmental Organization",
    "Non Clinical Non Governmental Organization",
    "Community Based Organization",
  ];

  const FACILITY_FEATURES = [
    "CT Scan",
    "Maternity Care",
    "Operation Theater",
    "Neonatal Care",
    "X-Ray",
  ];

  const CITIES = [
    "Mumbai",
    "Delhi",
    "Bangalore",
    "Hyderabad",
    "Chennai",
    "Kolkata",
    "Pune",
    "Ahmedabad",
    "Jaipur",
    "Kochi",
  ];

  let facilityType: string;
  let facilityName: string;
  let facilityFeatures: string[];
  let locationName: string;
  let description: string;
  let phoneNumber: string;
  let pinCode: string;
  let address: string;

  // Helper function to create a facility with mandatory fields only
  async function createFacilityWithMandatoryFields(page: Page) {
    await page.getByRole("button", { name: "Add Facility" }).click();
    await page
      .getByRole("combobox")
      .filter({ hasText: "Select Facility Type" })
      .click();
    await page.getByPlaceholder("Search facility type").fill(facilityType);
    await page.getByRole("option", { name: facilityType, exact: true }).click();
    await page
      .getByRole("textbox", { name: "Facility Name *" })
      .fill(facilityName);

    await page
      .getByRole("textbox", { name: "Phone Number *" })
      .fill(phoneNumber);
    await page.getByRole("spinbutton", { name: "PIN Code *" }).fill(pinCode);

    await pickFixtureDistrict(page);

    await page.getByRole("textbox", { name: "Address *" }).fill(address);
    await page.getByRole("button", { name: "Create Facility" }).click();

    // Verify facility was created successfully
    await expect(page.getByText("Facility created successfully")).toBeVisible();
  }

  /** Creates a facility with this test's data and opens its details page.
   *  Tests that edit or read a facility must use their own: the first row of
   *  the shared list is whichever facility a parallel test created last. */
  async function openOwnFacility(page: Page) {
    await createFacilityWithMandatoryFields(page);
    await page
      .getByRole("textbox", { name: "Search by facility name" })
      .fill(facilityName);
    await page.getByRole("link", { name: "View Facility" }).click();
    await expect(
      page.getByRole("heading", { name: facilityName }),
    ).toBeVisible();
  }

  test.beforeEach(async ({ page }) => {
    // Generate unique test data for each test run
    facilityType = faker.helpers.arrayElement(FACILITY_TYPES);
    locationName = faker.helpers.arrayElement(CITIES);
    facilityName = `${faker.company.name()} ${locationName}`;
    facilityFeatures = faker.helpers.arrayElements(FACILITY_FEATURES, 2);
    description = faker.lorem.sentence();
    phoneNumber = `987${faker.string.numeric(7)}`.replace(
      /(\d{5})(\d{5})/,
      "$1 $2",
    );
    pinCode = `67${faker.string.numeric(4)}`;
    address = faker.location.streetAddress();

    await mockLocationSearch(page);
    await openFixtureGovernmentOrganization(page);
    await page.getByRole("tab", { name: "Facilities" }).click();
  });

  test("Create a new facility with all fields", async ({ page }) => {
    await page.getByRole("button", { name: "Add Facility" }).click();
    await page
      .getByRole("combobox")
      .filter({ hasText: "Select Facility Type" })
      .click();
    await page.getByPlaceholder("Search facility type").fill(facilityType);
    await page.getByRole("option", { name: facilityType, exact: true }).click();
    await page
      .getByRole("textbox", { name: "Facility Name *" })
      .fill(facilityName);
    await page.getByRole("textbox", { name: "Description" }).fill(description);
    await page.getByRole("combobox", { name: "Features" }).click();

    for (const feature of facilityFeatures) {
      await page.getByRole("option", { name: feature, exact: true }).click();
    }
    // Click the Done button to confirm selection
    await page.getByRole("button", { name: "Done" }).click();

    await page
      .getByRole("textbox", { name: "Phone Number *" })
      .fill(phoneNumber);
    await page.getByRole("spinbutton", { name: "PIN Code *" }).fill(pinCode);

    await pickFixtureDistrict(page);

    await page.getByRole("textbox", { name: "Address *" }).fill(address);
    const locationPicker = page
      .getByRole("combobox")
      .filter({ hasText: "Search for a location" });
    await locationPicker.click();
    await expect(locationPicker).toHaveAttribute("aria-expanded", "true");
    await page.getByPlaceholder("Search option...").fill("ernakulam");
    const locationOption = page.getByRole("option", {
      name: "Ernakulam, Kerala, India",
    });
    await locationOption.waitFor({ state: "visible" });
    await locationOption.click();
    await page.getByRole("button", { name: "Create Facility" }).click();

    // Verify facility was created successfully
    await expect(page.getByText("Facility created successfully")).toBeVisible();

    // Navigate to the created facility
    await page
      .getByRole("textbox", { name: "Search by facility name" })
      .click();
    await page
      .getByRole("textbox", { name: "Search by facility name" })
      .fill(facilityName);
    await page.getByRole("link", { name: "View Facility" }).click();

    // Verify facility details (link navigates to /settings/general)
    await expect(
      page.getByRole("heading", { name: facilityName }),
    ).toBeVisible();
    await expect(facilityTypeLine(page, facilityName)).toHaveText(facilityType);
    await expect(page.getByText(address)).toBeVisible();
    await expect(page.getByText(description)).toBeVisible();
    await expect(
      page.getByRole("link", { name: `Call +91 ${phoneNumber}` }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "Show on Map" })).toBeVisible();

    await openConfigurationsItem(page, "Edit Facility Details");

    // Verify edit form opened
    const editDialog = page.getByRole("dialog", { name: "Edit Facility" });
    await expect(editDialog).toBeVisible();

    // Verify all form fields contain the correct data
    await expect(
      editDialog.getByRole("combobox").filter({ hasText: facilityType }),
    ).toBeVisible();
    await expect(
      editDialog.getByRole("textbox", { name: "Facility Name" }),
    ).toHaveValue(facilityName);
    await expect(
      editDialog.getByRole("textbox", { name: "Description" }),
    ).toHaveText(description);

    // Verify no. of facility features badge is displayed in the form
    await expect(
      editDialog.getByText(`${facilityFeatures.length} features selected`),
    ).toBeVisible();

    // Verify phone number (it's displayed with country code)
    await expect(
      editDialog.getByRole("textbox", { name: "Phone Number" }),
    ).toHaveValue(`+91 ${phoneNumber}`);

    // Verify PIN code
    await expect(
      editDialog.getByRole("spinbutton", { name: "PIN Code" }),
    ).toHaveValue(pinCode);

    // Verify address
    await expect(
      editDialog.getByRole("textbox", { name: "Address" }),
    ).toHaveValue(address);
  });

  test("Create a facility with only mandatory fields", async ({ page }) => {
    await test.step("Create facility with mandatory fields", async () => {
      await openOwnFacility(page);
    });

    // Verify facility details - only mandatory fields should be visible
    await expect(facilityTypeLine(page, facilityName)).toHaveText(facilityType);
    await expect(page.getByText(address)).toBeVisible();
    await expect(
      page.getByRole("link", { name: `Call +91 ${phoneNumber}` }),
    ).toBeVisible();

    // Verify "Show on Map" is NOT visible since we didn't provide location
    await expect(page.getByRole("link", { name: "Show on Map" })).toBeHidden();

    // Without a description the details card has no description section.
    await expect(page.locator('[data-cy="facility-description"]')).toHaveCount(
      0,
    );

    // Open edit form
    await openConfigurationsItem(page, "Edit Facility Details");

    // Verify edit form opened
    const editDialog = page.getByRole("dialog", { name: "Edit Facility" });
    await expect(editDialog).toBeVisible();

    // Verify mandatory fields contain the correct data
    await expect(
      editDialog.getByRole("combobox").filter({ hasText: facilityType }),
    ).toBeVisible();
    await expect(
      editDialog.getByRole("textbox", { name: "Facility Name" }),
    ).toHaveValue(facilityName);
    await expect(
      editDialog.getByRole("textbox", { name: "Phone Number" }),
    ).toHaveValue(`+91 ${phoneNumber}`);
    await expect(
      editDialog.getByRole("spinbutton", { name: "PIN Code" }),
    ).toHaveValue(pinCode);
    await expect(
      editDialog.getByRole("textbox", { name: "Address" }),
    ).toHaveValue(address);

    // Verify optional fields are empty
    await expect(
      editDialog.getByRole("textbox", { name: "Description" }),
    ).toHaveText("");

    // Verify no facility features are selected
    const featuresButton = editDialog.getByRole("combobox", {
      name: /^(Select Facility Features|Features)$/,
    });
    await expect(featuresButton).toBeVisible();
  });

  test("Validate required fields in facility creation form", async ({
    page,
  }) => {
    // Open the add facility form
    await page.getByRole("button", { name: "Add Facility" }).click();

    // Wait for the dialog to be visible
    const dialog = page.getByRole("dialog", { name: "Add New Facility" });
    await expect(dialog).toBeVisible();

    // Click Create Facility button without filling any fields
    await page.getByRole("button", { name: "Create Facility" }).click();

    // Helper function to validate required field errors
    const validateRequiredField = async (
      fieldLabel: string,
      errorMessage: string,
    ) => {
      const formItem = dialog
        .locator('div[data-slot="form-item"]')
        .filter({ hasText: fieldLabel })
        .first();
      await expect(
        formItem.locator('label[data-slot="form-label"]'),
      ).toBeVisible();
      await expect(
        formItem.locator('p[data-slot="form-message"]'),
      ).toContainText(errorMessage);
    };

    // Verify validation error messages are displayed for all required fields
    await validateRequiredField("Facility Type", "Facility type is required");
    await validateRequiredField("Facility Name", "Name is required");
    await validateRequiredField("Phone Number", "This field is required");
    await validateRequiredField("PIN Code", "Required");
    await validateRequiredField("Address", "Address is required");

    // Verify optional fields do NOT show validation errors
    await expect(dialog.getByText("Description").first()).toBeVisible();
    await expect(
      dialog.locator('p[data-slot="form-message"]', {
        hasText: /description/i,
      }),
    ).toBeHidden();

    await expect(dialog.getByText("Features").first()).toBeVisible();
    await expect(
      dialog.locator('p[data-slot="form-message"]', { hasText: /feature/i }),
    ).toBeHidden();
  });

  test("Edit a facility and verify changes", async ({ page }) => {
    await openOwnFacility(page);
    // Edit with fresh values, so the page can only show them once saved.
    description = faker.lorem.sentence();
    phoneNumber = `986${faker.string.numeric(7)}`.replace(
      /(\d{5})(\d{5})/,
      "$1 $2",
    );
    pinCode = `68${faker.string.numeric(4)}`;
    address = faker.location.streetAddress();

    // Click Edit Facility Details button
    await openConfigurationsItem(page, "Edit Facility Details");

    // Wait for edit dialog
    const editDialog = page.getByRole("dialog", { name: "Edit Facility" });
    await expect(editDialog).toBeVisible();

    // Update fields with data from beforeEach
    await editDialog
      .getByRole("textbox", { name: "Description" })
      .fill(description);
    await editDialog
      .getByRole("textbox", { name: "Phone Number" })
      .fill(phoneNumber);
    await editDialog
      .getByRole("spinbutton", { name: "PIN Code" })
      .fill(pinCode);
    await editDialog.getByRole("textbox", { name: "Address" }).fill(address);

    // Save changes
    await editDialog.getByRole("button", { name: "Update Facility" }).click();

    // Verify success message
    await expectToast(page, /Facility updated successfully/i);

    // Wait for dialog to close
    await expect(editDialog).toBeHidden();

    // Verify changes on the facility details page
    await expect(page.getByText(description)).toBeVisible();
    await expect(
      page.getByRole("link", { name: `Call +91 ${phoneNumber}` }),
    ).toBeVisible();
    await expect(page.getByText(address)).toBeVisible();

    // Open edit form again to verify data persistence
    await openConfigurationsItem(page, "Edit Facility Details");
    await expect(editDialog).toBeVisible();

    // Verify all edited fields contain the new data
    await expect(
      editDialog.getByRole("textbox", { name: "Description" }),
    ).toHaveText(description);
    await expect(
      editDialog.getByRole("textbox", { name: "Phone Number" }),
    ).toHaveValue(`+91 ${phoneNumber}`);
    await expect(
      editDialog.getByRole("spinbutton", { name: "PIN Code" }),
    ).toHaveValue(pinCode);
    await expect(
      editDialog.getByRole("textbox", { name: "Address" }),
    ).toHaveValue(address);
  });

  test("Verify phone number link redirects to calling app from facility details page", async ({
    page,
  }) => {
    await openOwnFacility(page);

    const phoneLink = page.getByRole("link", {
      name: `Call +91 ${phoneNumber}`,
    });
    // The href uses the raw E.164 number; the formatted number is display-only
    await expect(phoneLink).toHaveAttribute(
      "href",
      `tel:+91${phoneNumber.replace(/\s/g, "")}`,
    );
    await expect(phoneLink).toHaveText(`+91 ${phoneNumber}`);
  });

  test("Add location to an existing facility and verify Show on Map link redirection", async ({
    page,
  }) => {
    await openOwnFacility(page);

    // A facility created without a location has no map link yet
    await expect(page.getByRole("link", { name: "Show on Map" })).toHaveCount(
      0,
    );

    // Click Edit Facility Details button
    await openConfigurationsItem(page, "Edit Facility Details");

    // Wait for edit dialog
    const editDialog = page.getByRole("dialog", { name: "Edit Facility" });
    await expect(editDialog).toBeVisible();

    // Add location to the facility
    await page
      .getByRole("combobox")
      .filter({ hasText: "Search for a location" })
      .click();
    await page.getByPlaceholder("Search option...").fill(locationName);
    // Select the first location option that appears from the search results
    const locationOption = page.getByRole("option").first();
    await locationOption.waitFor({ state: "visible" });
    await locationOption.click();

    // Save changes
    const updateButton = editDialog.getByRole("button", {
      name: "Update Facility",
    });
    await updateButton.scrollIntoViewIfNeeded();
    await updateButton.click();

    // Verify success message
    await expectToast(page, /Facility updated successfully/i);

    // Wait for dialog to close
    await expect(editDialog).toBeHidden();

    // Verify "Show on Map" link is now visible
    const mapLink = page.getByRole("link", { name: "Show on Map" });
    await expect(mapLink).toBeVisible();

    // Verify the href contains a map URL (Google Maps or similar)
    const mapHref = await mapLink.getAttribute("href");
    expect(mapHref).toMatch(/maps\.google\.com|openstreetmap\.org/);
  });

  test("Create facility with mandatory fields and delete it", async ({
    page,
  }) => {
    await test.step("Create facility with mandatory fields", async () => {
      await openOwnFacility(page);
    });

    // Delete Facility is the last, destructive item of Configurations.
    await openConfigurationsItem(page, "Delete Facility");
    const dialog = page.getByRole("alertdialog", { name: "Delete Facility" });
    await expect(dialog).toContainText(
      `Are you sure you want to delete ${facilityName}? This action cannot be undone.`,
    );
    const confirmation = dialog.getByRole("textbox", {
      name: `Delete ${facilityName}`,
    });
    const deleteButton = dialog.getByRole("button", {
      name: "Delete Facility",
    });

    await test.step("Delete stays disabled until the text matches exactly", async () => {
      await expect(deleteButton).toBeDisabled();
      for (const attempt of [
        "Delete",
        facilityName,
        `Delete ${facilityName.toLowerCase()}`,
        `delete ${facilityName}`,
        `Delete ${facilityName} `,
      ]) {
        await confirmation.fill(attempt);
        await expect(deleteButton).toBeDisabled();
      }
      await confirmation.fill(`Delete ${facilityName}`);
      await expect(deleteButton).toBeEnabled();
    });

    await test.step("Deleting goes back to the facility list", async () => {
      await deleteButton.click();
      await expectToast(page, `${facilityName} has been deleted successfully.`);
      await expect(page).toHaveURL(/\/organization\/.+\/facilities/);
      await page
        .getByRole("textbox", { name: "Search by facility name" })
        .fill(facilityName);
      await expect(page.getByText("No facilities found")).toBeVisible();
      await expect(
        page.getByRole("link", { name: "View Facility" }),
      ).toHaveCount(0);
    });

    await test.step("The dashboard no longer lists it", async () => {
      await page.goto("/");
      const panel = page.getByRole("tabpanel", { name: "Facilities" });
      await panel.getByRole("textbox", { name: "Search" }).fill(facilityName);
      await expect(panel.getByText("No Results Found")).toBeVisible();
    });
  });

  test("a new facility has an Administration department with its creator as Facility Admin", async ({
    page,
  }) => {
    const administration = page
      .getByRole("row")
      .filter({ has: page.getByRole("cell", { name: "Administration" }) });

    await test.step("The new facility has no cover photo yet", async () => {
      await openOwnFacility(page);
      await expect(
        page.getByText(
          "No cover photo yet. It appears on this facility's card and page.",
        ),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Add cover photo" }),
      ).toBeVisible();
    });

    await test.step("Administration is its only department, at the root", async () => {
      await page
        .getByRole("link", { name: "Departments", exact: true })
        .click();
      await expect(administration).toContainText("Root");
      // The header row and Administration: no other department yet.
      await expect(page.getByRole("row")).toHaveCount(2);
    });

    await test.step("Its creator is the department's Facility Admin", async () => {
      await administration.click();
      await page.getByRole("tab", { name: "Users" }).click();
      const member = page
        .locator('[data-slot="card"]')
        .filter({ has: page.getByText("admin", { exact: true }) });
      await expect(member).toHaveCount(1);
      await expect(
        member.getByText("Facility Admin", { exact: true }),
      ).toBeVisible();
    });
  });

  test("rejects a short PIN code and an invalid phone number", async ({
    page,
  }) => {
    const dialog = page.getByRole("dialog", { name: "Add New Facility" });

    await test.step("Fill the form with a short PIN code and an invalid phone number", async () => {
      await page.getByRole("button", { name: "Add Facility" }).click();
      await page
        .getByRole("combobox")
        .filter({ hasText: "Select Facility Type" })
        .click();
      await page.getByPlaceholder("Search facility type").fill(facilityType);
      await page
        .getByRole("option", { name: facilityType, exact: true })
        .click();
      await dialog
        .getByRole("textbox", { name: "Facility Name *" })
        .fill(facilityName);
      await dialog
        .getByRole("textbox", { name: "Phone Number *" })
        .fill("12345");
      await dialog.getByRole("spinbutton", { name: "PIN Code *" }).fill("6712");
      await pickFixtureDistrict(page);
      await dialog.getByRole("textbox", { name: "Address *" }).fill(address);
      // The form starts with the facility public.
      await expect(
        dialog.getByRole("checkbox", { name: "Make this facility public" }),
      ).toBeChecked();
      await dialog.getByRole("button", { name: "Create Facility" }).click();
    });

    await test.step("Both fields are refused and nothing is created", async () => {
      await expect(dialog.getByText("Pincode must be 6 digits")).toBeVisible();
      await expect(
        dialog.getByText("Entered phone number is not valid"),
      ).toBeVisible();
      await expect(dialog).toBeVisible();
      await expect(page.getByText("Facility created successfully")).toHaveCount(
        0,
      );
    });

    await test.step("The facility is not listed", async () => {
      await dialog.getByRole("button", { name: "Close" }).click();
      await page
        .getByRole("textbox", { name: "Search by facility name" })
        .fill(facilityName);
      await expect(page.getByText("No facilities found")).toBeVisible();
    });
  });
});

test.describe("Facility details validation", () => {
  test("rejects a duplicate name and invalid contact details, and keeps Update disabled until a change", async ({
    page,
    request,
  }) => {
    const suffix = faker.string.alphanumeric(8);
    const other = await createFacility(request, {
      name: `Taken facility ${suffix}`,
    });
    const facility = await createFacility(request, {
      name: `Renamed facility ${suffix}`,
    });
    const newName = `Renamed facility ${suffix} B`;

    await page.goto(`/facility/${facility.id}/settings/general`);
    await expect(facilityTypeLine(page, facility.name)).toHaveText(
      "Private Hospital",
    );
    await openConfigurationsItem(page, "Edit Facility Details");
    const dialog = page.getByRole("dialog", { name: "Edit Facility" });
    const nameInput = dialog.getByRole("textbox", { name: "Facility Name" });
    const update = dialog.getByRole("button", { name: "Update Facility" });

    await test.step("Update is disabled until a field changes", async () => {
      await expect(nameInput).toHaveValue(facility.name);
      await expect(update).toBeDisabled();
    });

    await test.step("A short PIN code and an invalid phone number are refused", async () => {
      await dialog.getByRole("spinbutton", { name: "PIN Code" }).fill("6712");
      await dialog.getByRole("textbox", { name: "Phone Number" }).fill("12345");
      await update.click();
      await expect(dialog.getByText("Pincode must be 6 digits")).toBeVisible();
      await expect(
        dialog.getByText("Entered phone number is not valid"),
      ).toBeVisible();
      await dialog.getByRole("spinbutton", { name: "PIN Code" }).fill("682001");
      await dialog
        .getByRole("textbox", { name: "Phone Number" })
        .fill("9876543210");
      await expect(dialog.getByText("Pincode must be 6 digits")).toHaveCount(0);
    });

    await test.step("Another facility's name is refused, whatever its case and spaces", async () => {
      await nameInput.fill(`  ${other.name.toUpperCase()} `);
      await update.click();
      await expectAndDismissToast(
        page,
        "A facility with this name already exists",
      );
      await expect(dialog).toBeVisible();
    });

    await test.step("A new name and type show in the header", async () => {
      await nameInput.fill(newName);
      await dialog.getByRole("combobox", { name: "Private Hospital" }).click();
      await page
        .getByPlaceholder("Search facility type")
        .fill("Taluk Hospitals");
      await page
        .getByRole("option", { name: "Taluk Hospitals", exact: true })
        .click();
      await update.click();
      await expectToast(page, "Facility updated successfully");
      await expect(dialog).toBeHidden();
      await expect(facilityTypeLine(page, newName)).toHaveText(
        "Taluk Hospitals",
      );
      await page.reload();
      await expect(facilityTypeLine(page, newName)).toHaveText(
        "Taluk Hospitals",
      );
      await expect(
        page.getByRole("heading", { name: facility.name, exact: true }),
      ).toHaveCount(0);
    });
  });
});

test.describe("Add Facility permission", () => {
  test("a government Nurse sees the facilities but not Add Facility; an Administrator does", async ({
    browser,
    request,
  }) => {
    // Users of the fixture district, and a facility of their own in it. (A
    // new government organization would join the admin's Governance tab,
    // which the tests above pick their organization from.)
    const districtId = await governmentOrganizationIdByName(
      request,
      "Ernakulam",
    );
    const facility = await createFacility(request, {
      geoOrganizationId: districtId,
    });

    for (const [role, canAdd] of [
      ["Nurse", false],
      ["Administrator", true],
    ] as const) {
      await test.step(`${role}: Add Facility ${canAdd ? "shown" : "hidden"}`, async () => {
        const user = await createRoleUser({
          role,
          governmentOrganizationId: districtId,
        });
        const { context, page } = await newSignedInPage(browser, user);
        try {
          await page.goto(`/organization/${districtId}/facilities`);
          await page
            .getByRole("textbox", { name: "Search by facility name" })
            .fill(facility.name);
          await expect(
            page.getByRole("heading", { name: facility.name, exact: true }),
          ).toBeVisible();
          await expect(
            page.getByRole("button", { name: "Add Facility" }),
          ).toHaveCount(canAdd ? 1 : 0);
        } finally {
          await context.close();
        }
      });
    }
  });
});
