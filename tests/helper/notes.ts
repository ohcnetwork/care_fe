import { Page, Request, expect } from "@playwright/test";

/** Creates a discussion from an open notes page and waits until it is selected. */
export async function createNoteThread(page: Page, title: string) {
  await page.getByRole("button", { name: "New", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Start New Discussion" });
  await dialog.getByPlaceholder("Enter discussion title...").fill(title);
  await dialog.getByRole("button", { name: "Create", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole("heading", { level: 2, name: title, exact: true }),
  ).toBeVisible();
}

/** The message bubble whose text contains `text` in the selected discussion. */
export function noteItem(page: Page, text: string) {
  return page
    .getByRole("list", { name: "Discussion messages", exact: true })
    .getByRole("listitem")
    .filter({ hasText: text });
}

/** Sends a message in the selected discussion and waits until it is listed. */
export async function sendNote(page: Page, message: string) {
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .fill(message);
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(noteItem(page, message)).toBeVisible();
}

/** Whether a request is the PUT that updates a note or a discussion. */
export function isUpdateOf(resource: "note" | "thread", request: Request) {
  return (
    request.method() === "PUT" &&
    new RegExp(`/${resource}/[^/]+/$`).test(new URL(request.url()).pathname)
  );
}
