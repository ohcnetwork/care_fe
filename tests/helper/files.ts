import { expect, type Page } from "@playwright/test";
import { getFacilityId } from "tests/support/facilityId";
import { getPatientId } from "tests/support/patientId";

import { expectToast } from "tests/helper/ui";

export const FILE_FIXTURES = {
  png: "tests/fixtures/images/sample_img1.png",
  png2: "tests/fixtures/images/sample_img2.png",
  pdf: "tests/fixtures/sample.pdf",
  xlsx: "tests/fixtures/sample_file.xlsx",
} as const;

/** Opens the fixture patient's Files tab and waits for it to load. */
export async function openPatientFilesTab(page: Page) {
  await page.goto(`/facility/${getFacilityId()}/patient/${getPatientId()}`);
  const filesTab = page.getByRole("tab", { name: "Files" });
  await expect(filesTab).toBeVisible({ timeout: 10000 });
  await filesTab.click();
  await expect(page.getByRole("button", { name: "Add Files" })).toBeVisible({
    timeout: 10000,
  });
}

/** Uploads one file from the Files tab under `displayName`. */
export async function uploadPatientFile(
  page: Page,
  filePath: string,
  displayName: string,
) {
  await page.getByRole("button", { name: "Add Files" }).click();
  await expect(page.locator('input[type="file"]')).toBeAttached({
    timeout: 5000,
  });
  await page.locator('input[type="file"]').setInputFiles(filePath);

  const nameField = page.getByRole("textbox", { name: "File Name" }).first();
  await expect(nameField).toBeVisible({ timeout: 5000 });
  await nameField.fill(displayName);

  const uploadPromise = page.waitForResponse(
    (response) =>
      response.url().includes("/api/v1/files/") &&
      response.request().method() === "POST",
    { timeout: 15000 },
  );
  await page.getByRole("button", { name: "Upload" }).click();
  const response = await uploadPromise;
  expect(response.status()).toBe(200);
  await expectToast(page, "File Uploaded Successfully", { timeout: 10000 });
  await page.getByRole("button", { name: "Close toast" }).click();
  return response;
}

/** The list item of one file. Names are unique per test, so it is one row. */
export function fileListItem(page: Page, displayName: string) {
  return page.getByRole("listitem").filter({ hasText: displayName });
}

/** The file viewer, a dialog named after the file it shows. */
export function fileViewer(page: Page, fileName: string) {
  return page.getByRole("dialog", { name: fileName, exact: true });
}
