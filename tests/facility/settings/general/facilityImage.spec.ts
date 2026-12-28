import { createFacility } from "tests/helper/facilitySeed";
import { expectAndDismissToast, expectToast } from "tests/helper/ui";
import { expect, test } from "tests/test";

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Facility Image Settings", () => {
  let facilityId: string;

  // Each test edits the cover of a facility of its own: another test's upload
  // would make the popup show that image instead of the empty upload area.
  test.beforeEach(async ({ page, request }) => {
    facilityId = (await createFacility(request)).id;

    await page.goto(`/facility/${facilityId}/settings/general`);
  });

  test("Upload and Remove facility image", async ({ page }) => {
    const banner = page.locator('[data-cy="facility-cover"]');
    await expect(banner).toBeVisible();
    const originalHeight = await banner.evaluate(
      (element) => element.getBoundingClientRect().height,
    );
    await page
      .getByRole("button", { name: /^(Add|Edit) cover photo$/i })
      .click();

    const fileInput = page.locator("input[type='file']");
    await fileInput.setInputFiles("tests/fixtures/images/test-image.jpg");

    await page.getByRole("button", { name: "Crop" }).click();
    await page.getByRole("button", { name: "Upload", exact: true }).click();

    await expect(page.getByText("Cover image updated")).toBeVisible();
    const cover = page.locator('[data-cy="facility-cover-image"]');
    await expect(cover).toBeVisible();
    await expect
      .poll(() =>
        banner.evaluate((element) => element.getBoundingClientRect().height),
      )
      .toBe(originalHeight);
    await expect(cover).toHaveCSS("object-fit", "cover");

    await page
      .getByRole("button", { name: /^(Add|Edit) cover photo$/i })
      .click();
    await page.getByRole("button", { name: "Delete" }).click();

    await expect(page.getByText("Cover image deleted")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Add cover photo", exact: true }),
    ).toBeVisible();
    await expect(cover).toHaveCount(0);
  });

  test("Replace existing facility image with a new one", async ({ page }) => {
    // Upload first image
    await page
      .getByRole("button", { name: /^(Add|Edit) cover photo$/i })
      .click();

    await page
      .locator("input[type='file']")
      .setInputFiles("tests/fixtures/images/test-image.jpg");

    await page.getByRole("button", { name: "Crop" }).click();
    await page.getByRole("button", { name: "Upload", exact: true }).click();

    // Close the toast: the second upload shows the same text, and both
    // toasts on screen at once break the strict locator below.
    await expectAndDismissToast(page, "Cover image updated");

    // Replace with second image
    await page
      .getByRole("button", { name: /^(Add|Edit) cover photo$/i })
      .click();

    await page
      .locator("input[type='file']")
      .setInputFiles("tests/fixtures/images/test-image-2.jpg");

    await page.getByRole("button", { name: "Crop" }).click();
    await page.getByRole("button", { name: "Upload", exact: true }).click();

    await expect(page.getByText("Cover image updated")).toBeVisible();

    // Cleanup
    await page
      .getByRole("button", { name: /^(Add|Edit) cover photo$/i })
      .click();
    await page.getByRole("button", { name: "Delete" }).click();
    await expect(page.getByText("Cover image deleted")).toBeVisible();
  });

  test("Invalid image selection is cleared when upload popup is closed", async ({
    page,
  }) => {
    await page
      .getByRole("button", { name: /^(Add|Edit) cover photo$/i })
      .click();

    await page
      .locator("input[type='file']")
      .setInputFiles("tests/fixtures/images/test-image.jpg");

    await page.getByRole("button", { name: "Crop" }).click();

    // Close without uploading
    await page.getByRole("button", { name: "Cancel" }).click();

    // Wait for dialog to fully close
    await expect(page.getByRole("dialog")).toBeHidden();

    // Reopen and verify state was reset
    await page
      .getByRole("button", { name: /^(Add|Edit) cover photo$/i })
      .click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();

    await expect(dialog.getByText("Drag & drop image to upload")).toBeVisible({
      timeout: 15_000,
    });
    await expect(dialog.getByText("No image found.")).toBeVisible({
      timeout: 15_000,
    });

    await page.getByRole("button", { name: "Cancel" }).click();
  });
});

test.describe("Cover photo of a new facility", () => {
  test("adds and removes the cover of a facility that has none", async ({
    page,
    request,
  }) => {
    const facility = await createFacility(request);
    const emptyText =
      "No cover photo yet. It appears on this facility's card and page.";
    const cover = page.getByRole("img", { name: facility.name, exact: true });

    await page.goto(`/facility/${facility.id}/settings/general`);
    await expect(page.getByText(emptyText)).toBeVisible();
    await expect(cover).toHaveCount(0);

    await test.step("Upload a cover", async () => {
      await page.getByRole("button", { name: "Add cover photo" }).click();
      const dialog = page.getByRole("dialog", { name: "Edit Cover Photo" });
      await expect(dialog).toContainText("jpg, png, jpeg");
      await expect(dialog).toContainText("16:9");
      await dialog
        .locator("input[type='file']")
        .setInputFiles("tests/fixtures/images/test-image.jpg");
      await dialog.getByRole("button", { name: "Crop" }).click();
      await dialog.getByRole("button", { name: "Upload", exact: true }).click();
      await expectToast(page, "Cover Image Updated");
      await expect(dialog).toBeHidden();
    });

    await test.step("The General page shows it, also after a reload", async () => {
      await page.reload();
      await expect(cover).toBeVisible();
      await expect(page.getByText(emptyText)).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "Edit Cover Photo" }),
      ).toBeVisible();
    });

    await test.step("Delete it", async () => {
      await page.getByRole("button", { name: "Edit Cover Photo" }).click();
      const dialog = page.getByRole("dialog", { name: "Edit Cover Photo" });
      await dialog.getByRole("button", { name: "Delete" }).click();
      await expectToast(page, "Cover Image Deleted");
      await page.reload();
      await expect(page.getByText(emptyText)).toBeVisible();
      await expect(cover).toHaveCount(0);
    });
  });
});
