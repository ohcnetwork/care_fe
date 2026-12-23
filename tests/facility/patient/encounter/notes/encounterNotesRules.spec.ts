import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import {
  createTestEncounter,
  setEncounterStatus,
} from "tests/helper/encounter";
import {
  createNoteThread,
  createThreadViaApi,
  isUpdateOf,
  noteItem,
  postNotesViaApi,
  sendNote,
} from "tests/helper/notes";
import { createTestPatient } from "tests/helper/patient";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

// The rules of an encounter's discussions: titles, Markdown, failed saves,
// edit history, who may rename, and the read-only discussions of a closed
// encounter. Each test has a patient and encounter of its own.

const WRITE_DENIED =
  "You do not have permission to send or edit messages in this discussion.";

const threadButtons = (page: Page) =>
  page
    .getByRole("button")
    .filter({ has: page.getByRole("heading", { level: 4 }) });
const threadHeading = (page: Page, title: string) =>
  page.getByRole("heading", { level: 2, name: title, exact: true });
const newButton = (page: Page) =>
  page.getByRole("button", { name: "New", exact: true });
const messageBox = (page: Page) =>
  page.getByRole("textbox", { name: "Message", exact: true });
const sendButton = (page: Page) =>
  page.getByRole("button", { name: "Send message", exact: true });
const newDiscussionDialog = (page: Page) =>
  page.getByRole("dialog", { name: "Start New Discussion" });

test.describe("Encounter discussions: rules", () => {
  let facilityId: string;
  let patientId: string;
  let encounterId: string;
  let notesUrl: string;

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    patientId = await createTestPatient("Notes Rules");
    encounterId = await createTestEncounter(facilityId, patientId);
    notesUrl = `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/notes`;
  });

  test("a new encounter starts empty and the newest discussion is listed first", async ({
    page,
  }) => {
    const first = `First ${faker.string.alphanumeric(8)}`;
    const second = `Second ${faker.string.alphanumeric(8)}`;

    await test.step("No discussions yet", async () => {
      await page.goto(notesUrl);
      await expect(
        page.getByRole("heading", { name: "Welcome to Discussions" }),
      ).toBeVisible();
      await expect(
        page.getByText("No discussions yet", { exact: true }),
      ).toBeVisible();
    });

    await test.step("A new discussion opens with no messages", async () => {
      await createNoteThread(page, first);
      await expectToast(page, "Thread created successfully");
      await expect(
        page.getByText("Start the Conversation", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText("Be the first to send a message", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByLabel("0 messages", { exact: true }),
      ).toBeVisible();
    });

    await test.step("The newest discussion is listed first", async () => {
      await createNoteThread(page, second);
      await expect(threadButtons(page)).toHaveText([second, first]);
    });

    await test.step("After a reload the newest one opens", async () => {
      await page.reload();
      await expect(threadHeading(page, second)).toBeVisible();
      await expect(threadButtons(page)).toHaveText([second, first]);
    });
  });

  test("a title is required, a used template is dropped and a duplicate title is refused", async ({
    page,
  }) => {
    const dialog = newDiscussionDialog(page);
    const title = dialog.getByPlaceholder("Enter discussion title...");
    const create = dialog.getByRole("button", { name: "Create", exact: true });
    const creates: string[] = [];
    page.on("request", (request) => {
      if (
        request.method() === "POST" &&
        new URL(request.url()).pathname ===
          `/api/v1/patient/${patientId}/thread/`
      )
        creates.push(request.url());
    });

    await test.step("Create waits for a title", async () => {
      await page.goto(notesUrl);
      await newButton(page).click();
      await expect(dialog).toContainText(
        "Choose a template or enter a custom title",
      );
      await expect(create).toBeDisabled();
      await title.fill("   ");
      await expect(create).toBeDisabled();
    });

    await test.step("A template fills the title", async () => {
      await dialog.getByText("Treatment Plan", { exact: true }).click();
      await expect(title).toHaveValue("Treatment Plan");
      await create.click();
      await expect(dialog).toBeHidden();
      await expect(threadHeading(page, "Treatment Plan")).toBeVisible();
      expect(creates).toHaveLength(1);
    });

    await test.step("A used template is no longer offered", async () => {
      await newButton(page).click();
      await expect(
        dialog.getByText("Medication Notes", { exact: true }),
      ).toBeVisible();
      await expect(
        dialog.getByText("Treatment Plan", { exact: true }),
      ).toHaveCount(0);
    });

    await test.step("A title already in use is refused", async () => {
      await title.fill("Treatment Plan");
      await create.click();
      await expectToast(page, "Thread with this title already exists");
      await expect(dialog).toBeVisible();
      await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(dialog).toBeHidden();
      await expect(threadButtons(page)).toHaveText(["Treatment Plan"]);
      expect(creates).toHaveLength(1);
    });
  });

  test("messages render Markdown, and a failed send, edit or rename keeps the draft", async ({
    page,
  }) => {
    const threadTitle = `Thread ${faker.string.alphanumeric(8)}`;
    const bold = `Bold${faker.string.alphanumeric(6)}`;
    const url = `https://example.org/${faker.string.alphanumeric(8).toLowerCase()}`;
    const draft = `Draft ${faker.string.alphanumeric(8)}`;

    await test.step("Send waits for a message", async () => {
      await page.goto(notesUrl);
      await createNoteThread(page, threadTitle);
      await expect(sendButton(page)).toBeDisabled();
      await messageBox(page).fill("   ");
      await expect(sendButton(page)).toBeDisabled();
    });

    await test.step("Markdown is rendered", async () => {
      await messageBox(page).fill(`**${bold}** see ${url}`);
      await sendButton(page).click();
      const note = noteItem(page, bold);
      await expect(note).toBeVisible();
      await expect(note.locator("strong")).toHaveText(bold);
      await expect(note.getByRole("link", { name: url })).toHaveAttribute(
        "href",
        url,
      );
      await expect(note).not.toContainText("**");
    });

    await test.step("A message that cannot be sent stays in the box", async () => {
      await page.route("**/api/v1/patient/*/thread/*/note/", (route) =>
        route.request().method() === "POST"
          ? route.fulfill({ status: 400, json: { detail: "Rejected" } })
          : route.fallback(),
      );
      await messageBox(page).fill(draft);
      await sendButton(page).click();
      await expect(
        page.getByRole("alert").filter({
          hasText:
            "Your message could not be sent. The draft is still available; try again.",
        }),
      ).toBeVisible();
      await expect(messageBox(page)).toHaveValue(draft);
      await expect(noteItem(page, draft)).toHaveCount(0);

      await page.unrouteAll({ behavior: "wait" });
      await sendButton(page).click();
      await expect(noteItem(page, draft)).toBeVisible();
      await expect(messageBox(page)).toHaveValue("");
      await expect(
        page.getByText("Your message could not be sent.", { exact: false }),
      ).toHaveCount(0);
    });

    await test.step("An edit that cannot be saved stays in the editor", async () => {
      const edited = `Edited ${faker.string.alphanumeric(8)}`;
      await page.route(
        (u) => /\/thread\/[^/]+\/note\/[^/]+\/$/.test(u.pathname),
        (route) =>
          isUpdateOf("note", route.request())
            ? route.fulfill({ status: 400, json: { detail: "Rejected" } })
            : route.fallback(),
      );
      await noteItem(page, draft)
        .getByRole("button", { name: "Edit message", exact: true })
        .click();
      const editor = page.getByRole("textbox", {
        name: "Edit message",
        exact: true,
      });
      await editor.fill(edited);
      await page
        .getByRole("button", { name: "Save Changes", exact: true })
        .click();
      await expect(
        page.getByRole("alert").filter({
          hasText:
            "Your changes could not be saved. The draft is still available; try again.",
        }),
      ).toBeVisible();
      await expect(editor).toHaveValue(edited);
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(editor).toBeHidden();
      await expect(
        noteItem(page, draft).getByText("Edited", { exact: true }),
      ).toHaveCount(0);
      await page.unrouteAll({ behavior: "wait" });
    });

    await test.step("A title that cannot be saved keeps the dialog open", async () => {
      const newTitle = `Renamed ${faker.string.alphanumeric(8)}`;
      await page.route(
        (u) => /\/thread\/[^/]+\/$/.test(u.pathname),
        (route) =>
          isUpdateOf("thread", route.request())
            ? route.fulfill({ status: 400, json: { detail: "Rejected" } })
            : route.fallback(),
      );
      await page
        .getByRole("button", { name: "Rename discussion", exact: true })
        .click();
      const dialog = page.getByRole("dialog", {
        name: "Rename discussion",
        exact: true,
      });
      await dialog
        .getByRole("textbox", { name: "Discussion title", exact: true })
        .fill(newTitle);
      await dialog
        .getByRole("button", { name: "Save Changes", exact: true })
        .click();
      await expect(
        dialog.getByRole("alert").filter({
          hasText: "The discussion title could not be saved. Try again.",
        }),
      ).toBeVisible();
      await expect(
        dialog.getByRole("textbox", { name: "Discussion title", exact: true }),
      ).toHaveValue(newTitle);
      await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(threadHeading(page, threadTitle)).toBeVisible();
      await page.unrouteAll({ behavior: "wait" });
    });
  });

  test("a second edit adds to the message's edit history", async ({ page }) => {
    const threadTitle = `Thread ${faker.string.alphanumeric(8)}`;
    const original = `Original ${faker.string.alphanumeric(8)}`;
    const second = `Second ${faker.string.alphanumeric(8)}`;
    const third = `Third ${faker.string.alphanumeric(8)}`;
    const editor = page.getByRole("textbox", {
      name: "Edit message",
      exact: true,
    });

    await test.step("Start a discussion with a message", async () => {
      await page.goto(notesUrl);
      await createNoteThread(page, threadTitle);
      await sendNote(page, original);
    });

    await test.step("Edit the message twice", async () => {
      for (const [from, to] of [
        [original, second],
        [second, third],
      ]) {
        await noteItem(page, from)
          .getByRole("button", { name: "Edit message", exact: true })
          .click();
        await editor.fill(to);
        await Promise.all([
          page.waitForResponse(
            (response) =>
              isUpdateOf("note", response.request()) && response.ok(),
          ),
          page
            .getByRole("button", { name: "Save Changes", exact: true })
            .click(),
        ]);
        await expect(editor).toBeHidden();
      }
    });

    await test.step("After a reload the edit history lists both changes", async () => {
      await page.reload();
      const note = noteItem(page, third);
      await expect(note.getByText("Edited", { exact: true })).toBeVisible();
      await note.getByText("Edit history (2 changes)", { exact: true }).click();
      await expect(note.getByText(original, { exact: true })).toBeVisible();
      await expect(note.getByText(second, { exact: true })).toBeVisible();
    });
  });

  test("another user who can write the encounter can rename the discussion", async ({
    page,
    browser,
  }) => {
    const threadTitle = `Thread ${faker.string.alphanumeric(8)}`;
    const newTitle = `Renamed ${faker.string.alphanumeric(8)}`;
    await createThreadViaApi(patientId, threadTitle, { encounterId });

    const otherContext = await browser.newContext({
      storageState: "tests/.auth/facilityAdmin.json",
    });
    try {
      await test.step("The facility admin renames the discussion", async () => {
        const otherPage = await otherContext.newPage();
        await otherPage.goto(notesUrl);
        await expect(threadHeading(otherPage, threadTitle)).toBeVisible();
        await otherPage
          .getByRole("button", { name: "Rename discussion", exact: true })
          .click();
        const dialog = otherPage.getByRole("dialog", {
          name: "Rename discussion",
          exact: true,
        });
        await dialog
          .getByRole("textbox", { name: "Discussion title", exact: true })
          .fill(newTitle);
        await Promise.all([
          otherPage.waitForResponse(
            (response) =>
              isUpdateOf("thread", response.request()) && response.ok(),
          ),
          dialog
            .getByRole("button", { name: "Save Changes", exact: true })
            .click(),
        ]);
        await expect(threadHeading(otherPage, newTitle)).toBeVisible();
      });
    } finally {
      await otherContext.close();
    }

    await test.step("The new title shows for this user", async () => {
      await page.goto(notesUrl);
      await expect(threadHeading(page, newTitle)).toBeVisible();
      await expect(threadButtons(page)).toHaveText([newTitle]);
    });
  });

  test("a closed encounter's discussions can be read but not written", async ({
    page,
  }) => {
    const threadTitle = `Thread ${faker.string.alphanumeric(8)}`;
    const messages = [
      `First ${faker.string.alphanumeric(8)}`,
      `Second ${faker.string.alphanumeric(8)}`,
    ];
    const thread = await createThreadViaApi(patientId, threadTitle, {
      encounterId,
    });
    await postNotesViaApi(patientId, thread.id, messages);
    await setEncounterStatus(encounterId, "completed");

    await test.step("The messages are listed", async () => {
      await page.goto(notesUrl);
      await expect(threadHeading(page, threadTitle)).toBeVisible();
      await expect(
        page
          .getByRole("list", { name: "Discussion messages", exact: true })
          .getByRole("listitem"),
      ).toContainText(messages);
      await expect(
        page.getByRole("button", { name: "Refresh discussion", exact: true }),
      ).toBeEnabled();
    });

    await test.step("Nothing can be written", async () => {
      await expect(page.getByText(WRITE_DENIED, { exact: true })).toBeVisible();
      await expect(messageBox(page)).toHaveCount(0);
      await expect(sendButton(page)).toHaveCount(0);
      await expect(newButton(page)).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "Rename discussion", exact: true }),
      ).toHaveCount(0);
      // Not even the user's own messages.
      await expect(
        page.getByRole("button", { name: "Edit message", exact: true }),
      ).toHaveCount(0);
    });

    await test.step("A closed encounter with no discussion can't start one", async () => {
      const start = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
      const closedId = await createTestEncounter(facilityId, patientId, {
        status: "completed",
        period: { start, end: new Date().toISOString() },
      });
      await page.goto(
        `/facility/${facilityId}/patient/${patientId}/encounter/${closedId}/notes`,
      );
      await expect(
        page.getByRole("heading", { name: "Welcome to Discussions" }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Start New Discussion" }),
      ).toBeDisabled();
      await expect(newButton(page)).toHaveCount(0);
    });
  });
});
