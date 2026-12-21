import { faker } from "@faker-js/faker";
import { type Browser, expect, type Page, test } from "@playwright/test";
import { createTestEncounter } from "tests/helper/encounter";
import { createThreadViaApi, noteItem } from "tests/helper/notes";
import { createTestPatient } from "tests/helper/patient";
import {
  apiRequest,
  createRoleUser,
  newSignedInPage,
  type RoleUser,
} from "tests/helper/roleUser";
import { getFacilityId } from "tests/support/facilityId";

// A message whose delivery the discussion cannot confirm (the connection
// drops while it is sent) stays in the box, and is never sent again on its
// own: the doctor checks the discussion first, then either clears the box
// (it was delivered) or sends it once more (it was not). Each test has its
// own patient, encounter and discussion, and a doctor of the facility.

const DELIVERY_UNKNOWN =
  "We could not confirm whether your message was delivered. Refresh and check the discussion before sending it again.";

const messageBox = (page: Page) =>
  page.getByRole("textbox", { name: "Message", exact: true });
const sendButton = (page: Page) =>
  page.getByRole("button", { name: "Send message", exact: true });
const deliveryAlert = (page: Page) =>
  page.getByRole("alert").filter({ hasText: DELIVERY_UNKNOWN });
const alertButton = (page: Page, name: string) =>
  deliveryAlert(page).getByRole("button", { name, exact: true });

/** The messages of a discussion with exactly this text, read as the admin. */
async function storedCopies(patientId: string, threadId: string, text: string) {
  const { results } = await apiRequest<{ results: { message: string }[] }>(
    `/api/v1/patient/${patientId}/thread/${threadId}/note/?limit=100`,
  );
  return results.filter(({ message }) => message === text).length;
}

/** A doctor's page on a new encounter's discussion, which it selects. */
async function openDiscussion(browser: Browser) {
  const facilityId = getFacilityId();
  const patientId = await createTestPatient("Notes Delivery");
  const encounterId = await createTestEncounter(facilityId, patientId);
  const title = `Delivery ${faker.string.alphanumeric(8)}`;
  const thread = await createThreadViaApi(patientId, title, { encounterId });
  const doctor: RoleUser = await createRoleUser({ role: "Doctor" });
  const { context, page } = await newSignedInPage(browser, doctor);
  await page.goto(
    `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/notes`,
  );
  await expect(
    page.getByRole("heading", { level: 2, name: title, exact: true }),
  ).toBeVisible();
  await expect(messageBox(page)).toBeEditable();
  return { context, page, patientId, threadId: thread.id };
}

/** The send failed in a way that may or may not have stored the message. */
async function expectDeliveryUnknown(page: Page, text: string) {
  await expect(deliveryAlert(page)).toBeVisible();
  await expect(messageBox(page)).toHaveValue(text);
  // Sending again waits for the doctor to check the discussion.
  await expect(sendButton(page)).toBeDisabled();
  await expect(alertButton(page, "Check delivery")).toBeVisible();
  await expect(alertButton(page, "The message was delivered")).toHaveCount(0);
  await expect(alertButton(page, "I checked; retry sending")).toHaveCount(0);
}

test.describe("Encounter discussion: unconfirmed delivery", () => {
  test("a message whose request never reaches the server stays in the box, and retry sends it once", async ({
    browser,
  }) => {
    const { context, page, patientId, threadId } =
      await openDiscussion(browser);
    const text = `Blocked note ${faker.string.alphanumeric(8)}`;
    try {
      await test.step("Send while the connection is down", async () => {
        // The request fails on the way out, as when the network drops. (With
        // the browser offline the app holds the send until it is back online.)
        await page.route("**/api/v1/patient/*/thread/*/note/", (route) =>
          route.request().method() === "POST"
            ? route.abort("internetdisconnected")
            : route.fallback(),
        );
        await messageBox(page).fill(text);
        await sendButton(page).click();
        await expectDeliveryUnknown(page, text);
      });

      await test.step("Reconnected, Check delivery shows it is not in the discussion", async () => {
        await page.unrouteAll({ behavior: "wait" });
        await alertButton(page, "Check delivery").click();
        await expect(
          alertButton(page, "I checked; retry sending"),
        ).toBeVisible();
        await expect(
          alertButton(page, "The message was delivered"),
        ).toBeVisible();
        await expect(noteItem(page, text)).toHaveCount(0);
        await expect(messageBox(page)).toHaveValue(text);
        expect(await storedCopies(patientId, threadId, text)).toBe(0);
      });

      await test.step("I checked; retry sending sends it once and clears the box", async () => {
        await alertButton(page, "I checked; retry sending").click();
        await expect(noteItem(page, text)).toHaveCount(1);
        await expect(messageBox(page)).toHaveValue("");
        await expect(deliveryAlert(page)).toHaveCount(0);
        expect(await storedCopies(patientId, threadId, text)).toBe(1);
      });
    } finally {
      await context.close();
    }
  });

  test("a message whose reply is lost is found on Check delivery and cleared without a second copy", async ({
    browser,
  }) => {
    const { context, page, patientId, threadId } =
      await openDiscussion(browser);
    const text = `Lost reply note ${faker.string.alphanumeric(8)}`;
    try {
      await test.step("The message reaches the server, but its reply is lost", async () => {
        // The request is really sent and stored; the connection then drops
        // before the reply arrives, as on a flaky network.
        await page.route(
          "**/api/v1/patient/*/thread/*/note/",
          async (route) => {
            if (route.request().method() !== "POST") return route.fallback();
            await route.fetch();
            await route.abort("connectionreset");
          },
        );
        await messageBox(page).fill(text);
        await sendButton(page).click();
        await expectDeliveryUnknown(page, text);
        await page.unrouteAll({ behavior: "wait" });
        expect(await storedCopies(patientId, threadId, text)).toBe(1);
      });

      await test.step("Check delivery lists the stored message", async () => {
        await alertButton(page, "Check delivery").click();
        await expect(
          alertButton(page, "The message was delivered"),
        ).toBeVisible();
        await expect(noteItem(page, text)).toHaveCount(1);
        await expect(messageBox(page)).toHaveValue(text);
      });

      await test.step("The message was delivered clears the box and sends nothing", async () => {
        await alertButton(page, "The message was delivered").click();
        await expect(messageBox(page)).toHaveValue("");
        await expect(deliveryAlert(page)).toHaveCount(0);
        await expect(sendButton(page)).toBeDisabled();
        await expect(noteItem(page, text)).toHaveCount(1);
        expect(await storedCopies(patientId, threadId, text)).toBe(1);
      });
    } finally {
      await context.close();
    }
  });
});
