import { Page, Request, expect } from "@playwright/test";
import { apiRequest } from "tests/helper/roleUser";

/** A discussion, as the thread API returns it. */
export interface SeededThread {
  id: string;
  title: string;
}

/**
 * Creates a discussion through the API: an encounter's when `encounterId`
 * is given, else the patient's own. Acts as the admin unless `headers` are
 * given (for example an `ApiSession`'s).
 */
export function createThreadViaApi(
  patientId: string,
  title: string,
  {
    encounterId,
    headers,
  }: { encounterId?: string; headers?: Record<string, string> } = {},
): Promise<SeededThread> {
  return apiRequest<SeededThread>(`/api/v1/patient/${patientId}/thread/`, {
    body: { title, ...(encounterId && { encounter: encounterId }) },
    headers,
  });
}

/**
 * Posts messages to a discussion through the API, one after another, so
 * they are stored in this order. Acts as the admin unless `headers` are given.
 */
export async function postNotesViaApi(
  patientId: string,
  threadId: string,
  messages: string[],
  { headers }: { headers?: Record<string, string> } = {},
): Promise<void> {
  for (const message of messages) {
    await apiRequest(`/api/v1/patient/${patientId}/thread/${threadId}/note/`, {
      body: { message },
      headers,
    });
  }
}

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
