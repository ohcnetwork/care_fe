import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import { getFieldErrorMessage } from "tests/helper/error";
import { expectToast, selectComboboxOption } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";
import { getPatientId } from "tests/support/patientId";

test.use({ storageState: "tests/.auth/user.json" });

// `/facility/:facilityId/resource/:id/update` renders `ResourceForm`
// (src/components/Resource/ResourceForm.tsx) in edit mode: it loads the
// request, resets the form from it, and PUTs /api/v1/resource/:id/.

const detailUrl = /\/facility\/[^/]+\/resource\/[0-9a-f-]+$/;
const updateUrl = /\/facility\/[^/]+\/resource\/[0-9a-f-]+\/update$/;

const statusBadge = (page: Page, status: string) =>
  page.locator('[data-slot="badge"]').filter({ hasText: status });

test.describe("Resource request update status", () => {
  let facilityId: string;
  let patientId: string;
  let title: string;
  let reason: string;
  let contactName: string;

  /**
   * Creates a resource request through the UI and leaves the page on the
   * detail page of the new request. Seeding through the screens keeps each
   * test self-contained without touching the API directly.
   */
  async function createResourceRequest(page: Page) {
    await page.goto(`/facility/${facilityId}/patient/${patientId}`);
    await page.getByRole("tab", { name: "Requests" }).click();
    await page.getByRole("link", { name: "Create Request" }).click();

    await expect(
      page.getByRole("textbox", { name: "Request Title" }),
    ).toBeVisible();

    await selectComboboxOption(
      page.getByRole("combobox", { name: "Category" }),
      { name: "Medicines" },
    );
    await page.getByRole("textbox", { name: "Request Title" }).fill(title);
    await page
      .getByRole("textbox", { name: "Reason for Request" })
      .fill(reason);
    await selectComboboxOption(
      page
        .getByRole("combobox")
        .filter({ hasText: "Start typing to search..." }),
    );
    await page
      .getByRole("textbox", { name: "Name of Contact Person at" })
      .fill(contactName);
    await page
      .getByRole("textbox", { name: "Contact Person Number" })
      .fill(
        `${faker.helpers.arrayElement([7, 8, 9])}${faker.string.numeric(9)}`,
      );

    const created = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/v1/resource/" &&
        response.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Submit" }).click();
    expect((await created).status()).toBe(200);

    await page.waitForURL(detailUrl);
    await expect(
      page.locator('[data-slot="card-title"]').filter({ hasText: title }),
    ).toBeVisible();
  }

  /** Opens the edit form from the detail page and waits for the prefill. */
  async function openUpdateForm(page: Page) {
    await page.getByRole("link", { name: "Update Status" }).click();
    await page.waitForURL(updateUrl);
    await expect(
      page.getByRole("heading", { name: "Update Resource Request" }),
    ).toBeVisible();
    await expect(
      page.getByRole("textbox", { name: "Request Title" }),
    ).toHaveValue(title);
  }

  test.beforeAll(() => {
    facilityId = getFacilityId();
    patientId = getPatientId();
  });

  test.beforeEach(() => {
    title = `Resource ${faker.string.alphanumeric(6)}`;
    reason = faker.lorem.sentence();
    contactName = faker.person.fullName();
  });

  test("changes the status from Pending to Approved and keeps the other fields", async ({
    page,
  }) => {
    await test.step("Create a resource request through the UI", async () => {
      await createResourceRequest(page);
      await expect(statusBadge(page, "Pending")).toBeVisible();
    });

    await test.step("Open the update form and verify it is prefilled", async () => {
      await openUpdateForm(page);
      await expect(
        page.getByRole("textbox", { name: "Reason for Request" }),
      ).toHaveValue(reason);
      await expect(
        page.getByRole("textbox", { name: "Name of Contact Person at" }),
      ).toHaveValue(contactName);
      await expect(
        page.getByRole("combobox", { name: "Status *", exact: true }),
      ).toContainText("Pending");
    });

    await test.step("Set the status to Approved and submit", async () => {
      await selectComboboxOption(
        page.getByRole("combobox", { name: "Status *", exact: true }),
        { name: "Approved", exact: true },
      );
      // The Submit button is gated on the form being dirty in edit mode.
      const submit = page.getByRole("button", { name: "Submit" });
      await expect(submit).toBeEnabled();

      const updated = page.waitForResponse(
        (response) =>
          /^\/api\/v1\/resource\/[0-9a-f-]+\/$/.test(
            new URL(response.url()).pathname,
          ) && response.request().method() === "PUT",
      );
      await submit.click();
      expect((await updated).status()).toBe(200);
    });

    await test.step("Verify the toast, the redirect and the new status", async () => {
      await expectToast(page, "Resource updated successfully");
      await page.waitForURL(detailUrl);
      await expect(
        page.locator('[data-slot="card-title"]').filter({ hasText: title }),
      ).toBeVisible();
      await expect(statusBadge(page, "Approved")).toBeVisible();
      await expect(statusBadge(page, "Pending")).toBeHidden();
      await expect(page.getByText(reason)).toBeVisible();
      await expect(page.getByText(contactName)).toBeVisible();
    });

    await test.step("Verify the new status survives a reload", async () => {
      await page.reload();
      await expect(statusBadge(page, "Approved")).toBeVisible();
    });
  });

  test("rejects a whitespace-only title and stays on the update form", async ({
    page,
  }) => {
    await test.step("Create a resource request through the UI", async () => {
      await createResourceRequest(page);
    });

    await test.step("Replace the title with whitespace and submit", async () => {
      await openUpdateForm(page);
      await page.getByRole("textbox", { name: "Request Title" }).fill("   ");
      await page.getByRole("button", { name: "Submit" }).click();
    });

    await test.step("Verify the field error and that the page did not change", async () => {
      const error = getFieldErrorMessage(
        page.getByRole("textbox", { name: "Request Title" }),
      );
      await expect(error).toBeVisible();
      await expect(error).toHaveText("This field is required");
      await expect(page).toHaveURL(updateUrl);
    });
  });

  test("discards the change when the update form is cancelled", async ({
    page,
  }) => {
    await test.step("Create a resource request through the UI", async () => {
      await createResourceRequest(page);
    });

    await test.step("Change the status, then cancel", async () => {
      await openUpdateForm(page);
      await selectComboboxOption(
        page.getByRole("combobox", { name: "Status *", exact: true }),
        { name: "Rejected", exact: true },
      );
      await page.getByRole("button", { name: "Cancel" }).click();
    });

    await test.step("Verify the request is unchanged on the detail page", async () => {
      await page.waitForURL(detailUrl);
      await expect(
        page.locator('[data-slot="card-title"]').filter({ hasText: title }),
      ).toBeVisible();
      await expect(statusBadge(page, "Pending")).toBeVisible();
      await expect(statusBadge(page, "Rejected")).toBeHidden();
    });
  });
});
