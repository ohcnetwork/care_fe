/**
 * Files on the Files tab of a patient or an encounter: seeding through the
 * files API and the locators the file specs share.
 */
import { format } from "date-fns";
import { readFileSync } from "node:fs";
import path from "node:path";
import { apiRequest } from "tests/helper/roleUser";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";
import { getPatientId } from "tests/support/patientId";
import { expect, type Locator, type Page } from "tests/test";

/** What a file is attached to: a patient or an encounter. */
export type FileAssociation = "patient" | "encounter";

/** A file record, as the files API returns it. */
export interface FileRecord {
  id: string;
  name: string;
  /** With the dot, e.g. ".png". */
  extension: string;
  created_date: string;
  is_archived: boolean | null;
  archive_reason: string | null;
  archived_datetime: string | null;
}

/** MIME types of the fixture files, as the browser reports them. */
const MIME_TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".pdf": "application/pdf",
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

export const FILE_FIXTURES = {
  png: "tests/fixtures/images/sample_img1.png",
  png2: "tests/fixtures/images/sample_img2.png",
  /** One page. */
  pdf: "tests/fixtures/sample.pdf",
  /** Two pages: "First page of the sample" and "Second page of the sample". */
  twoPagePdf: "tests/fixtures/sample_two_pages.pdf",
  /** Two seconds of a tone. */
  wav: "tests/fixtures/sample_audio.wav",
  xlsx: "tests/fixtures/sample_file.xlsx",
  /** A header and three rows; one cell holds a quoted comma. */
  csv: "tests/fixtures/sample_vitals.csv",
} as const;

/**
 * Adds a file to a patient or an encounter as the admin, the way the upload
 * dialog does: create the record, PUT the bytes of `fixture` to its signed
 * URL, then mark the upload complete (the list shows only completed
 * uploads). With `withContent: false` it skips the bytes, for tests that only
 * need the row.
 */
export async function seedFile({
  type,
  associatingId,
  name,
  fixture,
  withContent = true,
}: {
  type: FileAssociation;
  associatingId: string;
  name: string;
  fixture: string;
  withContent?: boolean;
}): Promise<FileRecord> {
  const extension = path.extname(fixture).toLowerCase();
  const mimeType = MIME_TYPES[extension];
  if (!mimeType) throw new Error(`No MIME type for ${fixture}`);
  const created = await apiRequest<{ id: string; signed_url: string }>(
    "/api/v1/files/",
    {
      body: {
        original_name: path.basename(fixture),
        name,
        file_type: type,
        file_category: "unspecified",
        associating_id: associatingId,
        mime_type: mimeType,
      },
    },
  );
  if (withContent) {
    const upload = await fetch(created.signed_url, {
      method: "PUT",
      headers: { "Content-Type": mimeType },
      body: readFileSync(fixture),
    });
    if (!upload.ok) {
      throw new Error(
        `Uploading ${fixture} failed: ${upload.status} — ${await upload.text()}`,
      );
    }
  }
  return apiRequest<FileRecord>(
    `/api/v1/files/${created.id}/mark_upload_completed/`,
    { method: "POST" },
  );
}

/** Archives a file as the admin, with this reason. */
export function archiveFileViaApi(
  fileId: string,
  reason: string,
): Promise<FileRecord> {
  return apiRequest<FileRecord>(`/api/v1/files/${fileId}/archive/`, {
    body: { archive_reason: reason },
  });
}

/** The completed files of a patient or an encounter, newest first, as the admin. */
export async function listFilesViaApi(
  type: FileAssociation,
  associatingId: string,
): Promise<FileRecord[]> {
  const search = new URLSearchParams({
    file_type: type,
    associating_id: associatingId,
    ordering: "-created_date",
    limit: "100",
  });
  return (
    await apiRequest<{ results: FileRecord[] }>(`/api/v1/files/?${search}`)
  ).results;
}

/** The region that holds the toasts. */
export function toastRegion(page: Page): Locator {
  return page.getByRole("region", { name: /Notifications/ });
}

interface UserName {
  username: string;
  first_name: string;
  last_name: string;
  prefix?: string | null;
  suffix?: string | null;
}

/** A user's name as the Files list shows it (`formatName`). */
export function userDisplayName(user: UserName): string {
  const name = [user.prefix, user.first_name, user.last_name, user.suffix]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(" ");
  return name || user.username;
}

/** The admin's name as **Shared By** and **Archived by** show it. */
export async function adminDisplayName(): Promise<string> {
  return userDisplayName(
    await apiRequest<UserName>("/api/v1/users/getcurrentuser/"),
  );
}

/**
 * The day group the list shows a file under: "Today", "Yesterday" or
 * "05 December 2026". The row itself shows the time.
 */
export function listDate(createdDate: string): string {
  const day = new Date(createdDate);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (day.toDateString() === today.toDateString()) return "Today";
  if (day.toDateString() === yesterday.toDateString()) return "Yesterday";
  return format(day, "dd MMMM yyyy");
}

/** Date and time as the archive details show them: "05 Dec 2026, 03:04 PM". */
export function listDateTime(date: string): string {
  return format(new Date(date), "dd MMM yyyy, hh:mm a");
}

/** The name the list shows for a file: its name and its extension. */
export function fileLabel(file: Pick<FileRecord, "name" | "extension">) {
  return `${file.name}${file.extension}`;
}

/** The files in the Files list, one list item each. */
export function fileRows(page: Page): Locator {
  return page
    .getByRole("listitem")
    .filter({ has: page.getByRole("button", { name: /^Open / }) });
}

/** The list item of the file named exactly `label` ("name.png"). */
export function fileRow(page: Page, label: string): Locator {
  return fileRows(page).filter({
    has: page.getByRole("button", { name: `Open ${label}`, exact: true }),
  });
}

/**
 * Checks what a file's list item shows: its kind ("Image"), who shared it,
 * and the day group it is listed under (`listDate`).
 */
export async function expectFileRow(
  row: Locator,
  { type, sharedBy, date }: { type: string; sharedBy: string; date: string },
) {
  await expect(row).toContainText(type);
  await expect(row).toContainText(sharedBy);
  await expect(
    row
      .page()
      .getByRole("region", { name: date, exact: true })
      .filter({ has: row }),
  ).toBeVisible();
}

/** Opens a file's **More Actions** menu and returns the menu. */
export async function openMoreActions(row: Locator): Promise<Locator> {
  await row.getByRole("button", { name: "More Actions" }).click();
  const menu = row.page().getByRole("menu");
  await expect(menu).toBeVisible();
  return menu;
}

/**
 * Waits for the Files sub-tab to finish loading: the search box shows and the
 * list (or its empty state) replaced the loading skeleton.
 */
export async function waitForFilesList(page: Page) {
  await expect(
    page.getByRole("textbox", { name: "Search files" }),
  ).toBeVisible();
  await expect(page.getByRole("status", { name: "Loading..." })).toHaveCount(0);
}

/**
 * Selects **Add Files** → **Upload From Device** and picks `files` in the
 * file chooser. Returns the upload dialog.
 */
export async function chooseFilesToUpload(
  page: Page,
  files: string | string[],
): Promise<Locator> {
  await page.getByRole("button", { name: "Add Files" }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("menuitem", { name: "Upload From Device" }).click();
  await (await chooser).setFiles(files);
  const count = Array.isArray(files) ? files.length : 1;
  const dialog = page.getByRole("dialog", {
    name: count > 1 ? "Upload Files" : "Upload File",
  });
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Opens the fixture patient's Files tab and waits for it to load. */
export async function openPatientFilesTab(page: Page) {
  await page.goto(`/facility/${getFacilityId()}/patient/${getPatientId()}`);
  const filesTab = page.getByRole("tab", { name: "Files" });
  await expect(filesTab).toBeVisible();
  await filesTab.click();
  await expect(page.getByRole("button", { name: "Add Files" })).toBeVisible();
}

/** Uploads one file from the Files tab under `displayName`. */
export async function uploadPatientFile(
  page: Page,
  filePath: string,
  displayName: string,
) {
  await page.getByRole("button", { name: "Add Files" }).click();
  await expect(page.locator('input[type="file"]')).toBeAttached();
  await page.locator('input[type="file"]').setInputFiles(filePath);

  const nameField = page.getByRole("textbox", { name: "File Name" }).first();
  await expect(nameField).toBeVisible();
  await nameField.fill(displayName);

  const uploadPromise = page.waitForResponse(
    (response) =>
      response.url().includes("/api/v1/files/") &&
      response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Upload" }).click();
  const response = await uploadPromise;
  expect(response.status()).toBe(200);
  await expectToast(page, "File Uploaded Successfully");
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
