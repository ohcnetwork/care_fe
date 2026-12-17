import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import { createTestEncounter } from "tests/helper/encounter";
import {
  createThreadViaApi,
  noteItem,
  postNotesViaApi,
} from "tests/helper/notes";
import { createTestPatient } from "tests/helper/patient";
import { apiLogin, createRoleUser } from "tests/helper/roleUser";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

// Finding an encounter's discussions and their messages: the newest
// discussion first, older messages 20 at a time, refreshing for other
// users' messages, an earlier encounter's discussions (read-only), and a
// user who may not read them. Discussions and messages are seeded through
// the API.

const WRITE_DENIED =
  "You do not have permission to send or edit messages in this discussion.";

const threadButtons = (page: Page) =>
  page
    .getByRole("button")
    .filter({ has: page.getByRole("heading", { level: 4 }) });
const threadHeading = (page: Page, title: string) =>
  page.getByRole("heading", { level: 2, name: title, exact: true });
const messages = (page: Page) =>
  page
    .getByRole("list", { name: "Discussion messages", exact: true })
    .getByRole("listitem");

test.describe("Find an encounter's discussions", () => {
  let facilityId: string;
  let patientId: string;
  let encounterId: string;
  let notesUrl: string;

  test.beforeEach(async () => {
    facilityId = getFacilityId();
    patientId = await createTestPatient("Notes Find");
    encounterId = await createTestEncounter(facilityId, patientId);
    notesUrl = `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/notes`;
  });

  test("shows the latest 20 messages and loads older ones 20 at a time", async ({
    page,
  }) => {
    const tag = faker.string.alphanumeric(6);
    const sent = Array.from(
      { length: 25 },
      (_, index) => `Note ${String(index + 1).padStart(2, "0")} ${tag}`,
    );
    const thread = await createThreadViaApi(
      patientId,
      `Paging ${faker.string.alphanumeric(8)}`,
      { encounterId },
    );
    await postNotesViaApi(patientId, thread.id, sent);

    await test.step("The latest 20 show, newest last", async () => {
      await page.goto(notesUrl);
      await expect(threadHeading(page, thread.title)).toBeVisible();
      await expect(
        page.getByLabel("25 messages", { exact: true }),
      ).toBeVisible();
      await expect(messages(page)).toHaveCount(20);
      await expect(messages(page).first()).toContainText(sent[5]);
      await expect(messages(page).last()).toContainText(sent[24]);
      await expect(noteItem(page, sent[4])).toHaveCount(0);
    });

    await test.step("Load older messages adds the rest above", async () => {
      await page
        .getByRole("button", { name: "Load older messages", exact: true })
        .click();
      await expect(messages(page)).toHaveCount(25);
      await expect(messages(page)).toContainText(sent);
      await expect(
        page.getByRole("button", { name: "Load older messages", exact: true }),
      ).toHaveCount(0);
    });
  });

  test("the newest discussion opens first and Refresh shows another user's new message", async ({
    page,
  }) => {
    const older = await createThreadViaApi(
      patientId,
      `Older ${faker.string.alphanumeric(8)}`,
      { encounterId },
    );
    const newer = await createThreadViaApi(
      patientId,
      `Newer ${faker.string.alphanumeric(8)}`,
      { encounterId },
    );
    const reply = `Reply ${faker.string.alphanumeric(10)}`;

    await test.step("The newest discussion is first and open", async () => {
      await page.goto(notesUrl);
      await expect(threadButtons(page)).toHaveText([newer.title, older.title]);
      await expect(threadHeading(page, newer.title)).toBeVisible();
    });

    await test.step("Another user replies in the older one", async () => {
      await threadButtons(page).filter({ hasText: older.title }).click();
      await expect(threadHeading(page, older.title)).toBeVisible();
      await expect(
        page.getByText("Start the Conversation", { exact: true }),
      ).toBeVisible();
      const doctor = await createRoleUser({ role: "Doctor" });
      const { headers } = await apiLogin(doctor);
      await postNotesViaApi(patientId, older.id, [reply], { headers });

      await page
        .getByRole("button", { name: "Refresh discussion", exact: true })
        .click();
      const note = noteItem(page, reply);
      await expect(note).toBeVisible();
      await expect(note).toContainText(
        `${doctor.firstName} ${doctor.lastName}`,
      );
      // Another user's message offers no Edit.
      await expect(
        note.getByRole("button", { name: "Edit message", exact: true }),
      ).toHaveCount(0);
    });
  });

  test.describe("an earlier encounter", () => {
    test.use({ viewport: { width: 1440, height: 900 } });

    test("its discussions, picked from Encounter History, can be read but not written", async ({
      page,
    }) => {
      // The other encounter is still open: it is read-only only because it
      // is not the encounter this page is for.
      const otherId = await createTestEncounter(facilityId, patientId, {
        encounterClass: "emer",
      });
      const thread = await createThreadViaApi(
        patientId,
        `Emergency ${faker.string.alphanumeric(8)}`,
        { encounterId: otherId },
      );
      const message = `Earlier ${faker.string.alphanumeric(10)}`;
      await postNotesViaApi(patientId, thread.id, [message]);

      await test.step("This encounter has no discussions of its own", async () => {
        await page.goto(notesUrl);
        await expect(
          page.getByText("No discussions yet", { exact: true }),
        ).toBeVisible();
      });

      await test.step("Pick the other encounter from Encounter History", async () => {
        await page
          .getByRole("button", { name: /^Encounter History(\s*\d+)?$/ })
          .click();
        const history = page.getByRole("dialog", {
          name: "Encounter History",
          exact: true,
        });
        // Each card renders twice, for wide and narrow screens.
        await history
          .getByRole("button", { pressed: false })
          .filter({ hasText: "Emergency", visible: true })
          .click();
        await expect(history).toBeHidden();
        await expect(page).toHaveURL(
          (url) =>
            url.pathname.endsWith("/notes") &&
            url.searchParams.get("selectedEncounter") === otherId,
        );
        await expect(
          page.getByText("Viewing another encounter", { exact: true }),
        ).toBeVisible();
      });

      await test.step("Its discussion can be read but not written", async () => {
        await expect(threadHeading(page, thread.title)).toBeVisible();
        await expect(noteItem(page, message)).toBeVisible();
        await expect(
          page.getByText(WRITE_DENIED, { exact: true }),
        ).toBeVisible();
        await expect(
          page.getByRole("textbox", { name: "Message", exact: true }),
        ).toHaveCount(0);
        await expect(
          page.getByRole("button", { name: "New", exact: true }),
        ).toHaveCount(0);
        await expect(
          page.getByRole("button", { name: "Rename discussion", exact: true }),
        ).toHaveCount(0);
        await expect(
          page.getByRole("button", { name: "Edit message", exact: true }),
        ).toHaveCount(0);
      });
    });
  });

  test.describe("a user who cannot read the encounter", () => {
    test.use({ storageState: "tests/.auth/staff.json" });

    test("cannot open its discussions", async ({ page }) => {
      // Staff sees the encounter but does not hold Can Read Encounter.
      const thread = await createThreadViaApi(
        patientId,
        `Hidden ${faker.string.alphanumeric(8)}`,
        { encounterId },
      );

      await test.step("Open the encounter's discussions", async () => {
        await page.goto(notesUrl);
      });

      await test.step("Access is denied and nothing is listed", async () => {
        await expect(
          page
            .getByRole("alert")
            .filter({ hasText: "You cannot access this discussion." }),
        ).toBeVisible();
        await expect(page.getByText(thread.title)).toHaveCount(0);
        await expect(
          page.getByRole("button", { name: "New", exact: true }),
        ).toHaveCount(0);
      });
    });
  });
});
