import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import {
  createNoteThread,
  isUpdateOf,
  noteItem,
  sendNote,
} from "tests/helper/notes";
import { getEncounterId } from "tests/support/encounterId";
import { getFacilityId } from "tests/support/facilityId";
import { getPatientId } from "tests/support/patientId";

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Encounter Notes - Editing notes and discussion titles", () => {
  let notesUrl: string;
  let threadTitle: string;

  test.beforeEach(async ({ page }) => {
    notesUrl = `/facility/${getFacilityId()}/patient/${getPatientId()}/encounter/${getEncounterId()}/notes`;
    threadTitle = `Thread ${faker.string.alphanumeric(8)}`;
    await page.goto(notesUrl);
    await createNoteThread(page, threadTitle);
  });

  test("edits own note and lists the previous version in its edit history", async ({
    page,
  }) => {
    const original = `Original note ${faker.string.alphanumeric(8)}`;
    const edited = `Edited note ${faker.string.alphanumeric(8)}`;
    const editor = page.getByRole("textbox", {
      name: "Edit message",
      exact: true,
    });

    await test.step("Send a note", async () => {
      await sendNote(page, original);
    });

    await test.step("Edit the note", async () => {
      await noteItem(page, original)
        .getByRole("button", { name: "Edit message", exact: true })
        .click();
      await expect(editor).toHaveValue(original);
      await editor.fill(edited);
      const [response] = await Promise.all([
        page.waitForResponse((response) =>
          isUpdateOf("note", response.request()),
        ),
        page.getByRole("button", { name: "Save Changes", exact: true }).click(),
      ]);
      expect(response.status()).toBe(200);
      expect(await response.json()).toMatchObject({
        message: edited,
        message_history: {
          history: [expect.objectContaining({ message: original })],
        },
      });
      await expect(editor).toBeHidden();
      await expect(
        noteItem(page, edited).getByText("Edited", { exact: true }),
      ).toBeVisible();
    });

    await test.step("Verify the edit and its history persist", async () => {
      await page.reload();
      await page.getByRole("button").filter({ hasText: threadTitle }).click();
      const note = noteItem(page, edited);
      await expect(note.getByText(edited, { exact: true })).toBeVisible();
      await expect(note.getByText("Edited", { exact: true })).toBeVisible();
      await note.getByText("Edit history (1 change)", { exact: true }).click();
      await expect(note.getByText(original, { exact: true })).toBeVisible();
    });
  });

  test("does not save a note edit that is unchanged, blank or cancelled", async ({
    page,
  }) => {
    const original = `Original note ${faker.string.alphanumeric(8)}`;
    const discarded = `Discarded edit ${faker.string.alphanumeric(8)}`;
    const editor = page.getByRole("textbox", {
      name: "Edit message",
      exact: true,
    });
    const save = page.getByRole("button", {
      name: "Save Changes",
      exact: true,
    });
    const updates: string[] = [];
    page.on("request", (request) => {
      if (isUpdateOf("note", request)) updates.push(request.url());
    });

    await test.step("Send a note and open its editor", async () => {
      await sendNote(page, original);
      await noteItem(page, original)
        .getByRole("button", { name: "Edit message", exact: true })
        .click();
      await expect(editor).toHaveValue(original);
    });

    await test.step("Save stays disabled until the text changes", async () => {
      await expect(save).toBeDisabled();
      await editor.fill("   ");
      await expect(save).toBeDisabled();
      await editor.fill(discarded);
      await expect(save).toBeEnabled();
    });

    await test.step("Cancel discards the draft", async () => {
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(editor).toBeHidden();
      const note = noteItem(page, original);
      await expect(note.getByText(original, { exact: true })).toBeVisible();
      await expect(note.getByText("Edited", { exact: true })).toHaveCount(0);
      await expect(page.getByText(discarded)).toHaveCount(0);

      await note
        .getByRole("button", { name: "Edit message", exact: true })
        .click();
      await expect(editor).toHaveValue(original);
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(editor).toBeHidden();
      expect(updates).toHaveLength(0);
    });
  });

  test("renames the discussion and keeps the new title after reload", async ({
    page,
  }) => {
    const newTitle = `Renamed ${faker.string.alphanumeric(8)}`;
    const dialog = page.getByRole("dialog", {
      name: "Rename discussion",
      exact: true,
    });
    const titleInput = dialog.getByRole("textbox", {
      name: "Discussion title",
      exact: true,
    });

    await test.step("Rename the discussion", async () => {
      await page
        .getByRole("button", { name: "Rename discussion", exact: true })
        .click();
      await expect(titleInput).toHaveValue(threadTitle);
      await titleInput.fill(newTitle);
      const [response] = await Promise.all([
        page.waitForResponse((response) =>
          isUpdateOf("thread", response.request()),
        ),
        dialog
          .getByRole("button", { name: "Save Changes", exact: true })
          .click(),
      ]);
      expect(response.status()).toBe(200);
      expect(await response.json()).toMatchObject({ title: newTitle });
      await expect(dialog).toBeHidden();
    });

    await test.step("Verify the header and discussion list show the new title", async () => {
      await expect(
        page.getByRole("heading", { level: 2, name: newTitle, exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("button").filter({ hasText: newTitle }),
      ).toBeVisible();
      await expect(
        page.getByRole("button").filter({ hasText: threadTitle }),
      ).toHaveCount(0);
    });

    await test.step("Verify the new title persists", async () => {
      await page.reload();
      await expect(
        page.getByRole("button").filter({ hasText: newTitle }),
      ).toBeVisible();
      await expect(
        page.getByRole("button").filter({ hasText: threadTitle }),
      ).toHaveCount(0);
    });
  });

  test("does not rename the discussion when the title is blank or the dialog is cancelled", async ({
    page,
  }) => {
    const discardedTitle = `Discarded ${faker.string.alphanumeric(8)}`;
    const dialog = page.getByRole("dialog", {
      name: "Rename discussion",
      exact: true,
    });
    const titleInput = dialog.getByRole("textbox", {
      name: "Discussion title",
      exact: true,
    });
    const save = dialog.getByRole("button", {
      name: "Save Changes",
      exact: true,
    });
    const updates: string[] = [];
    page.on("request", (request) => {
      if (isUpdateOf("thread", request)) updates.push(request.url());
    });

    await test.step("Save stays disabled for a blank title", async () => {
      await page
        .getByRole("button", { name: "Rename discussion", exact: true })
        .click();
      await titleInput.fill("   ");
      await expect(save).toBeDisabled();
      await titleInput.fill(discardedTitle);
      await expect(save).toBeEnabled();
    });

    await test.step("Cancel keeps the current title", async () => {
      await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(dialog).toBeHidden();
      await expect(
        page.getByRole("heading", { level: 2, name: threadTitle, exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("button").filter({ hasText: discardedTitle }),
      ).toHaveCount(0);

      await page
        .getByRole("button", { name: "Rename discussion", exact: true })
        .click();
      await expect(titleInput).toHaveValue(threadTitle);
      await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(dialog).toBeHidden();
      expect(updates).toHaveLength(0);
    });
  });

  test("other users see the edit history but can edit only their own notes", async ({
    page,
    browser,
  }) => {
    const original = `Original note ${faker.string.alphanumeric(8)}`;
    const edited = `Edited note ${faker.string.alphanumeric(8)}`;
    const reply = `Reply ${faker.string.alphanumeric(8)}`;

    await test.step("Send and edit a note", async () => {
      await sendNote(page, original);
      await noteItem(page, original)
        .getByRole("button", { name: "Edit message", exact: true })
        .click();
      await page
        .getByRole("textbox", { name: "Edit message", exact: true })
        .fill(edited);
      await Promise.all([
        page.waitForResponse(
          (response) => isUpdateOf("note", response.request()) && response.ok(),
        ),
        page.getByRole("button", { name: "Save Changes", exact: true }).click(),
      ]);
    });

    const otherContext = await browser.newContext({
      storageState: "tests/.auth/facilityAdmin.json",
    });
    try {
      const otherPage = await otherContext.newPage();

      await test.step("Another user sees the edit and its history", async () => {
        await otherPage.goto(notesUrl);
        await otherPage
          .getByRole("button")
          .filter({ hasText: threadTitle })
          .click();
        const note = noteItem(otherPage, edited);
        await expect(note.getByText("Edited", { exact: true })).toBeVisible();
        await note
          .getByText("Edit history (1 change)", { exact: true })
          .click();
        await expect(note.getByText(original, { exact: true })).toBeVisible();
        await expect(
          note.getByRole("button", { name: "Edit message", exact: true }),
        ).toHaveCount(0);
      });

      await test.step("The other user can edit their own reply", async () => {
        await sendNote(otherPage, reply);
        await expect(
          noteItem(otherPage, reply).getByRole("button", {
            name: "Edit message",
            exact: true,
          }),
        ).toBeVisible();
      });
    } finally {
      await otherContext.close();
    }
  });
});
