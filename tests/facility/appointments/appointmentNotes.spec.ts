import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import { createPractitioner } from "tests/helper/appointments";
import { createTestAppointment } from "tests/helper/scheduling";

test.use({ storageState: "tests/.auth/user.json" });

test("appointment notes keep typed letters and save and render Markdown", async ({
  page,
  request,
}) => {
  const { facilityId, appointment, path } = await createTestAppointment(
    request,
    {
      // A practitioner of its own: the shared admin's schedules would pile
      // up on the day in every run.
      resourceId: (await createPractitioner()).id,
      patientNamePrefix: "Appointment Markdown",
      name: `Markdown notes ${faker.string.alphanumeric(8)}`,
      sessionName: "Notes session",
      reason: "Notes regression",
      start: "01:00",
      end: "01:30",
    },
  );
  await page.goto(path);
  await page.getByRole("button", { name: "Actions", exact: true }).click();
  await page
    .getByRole("menuitem", { name: "Cancel Appointment", exact: true })
    .click();
  const dialog = page.getByRole("alertdialog");
  const editor = dialog.getByRole("textbox");
  await expect(editor).toBeEditable();
  await editor.pressSequentially("Care abcdefghijklmnopqrstuvwxyz");
  await expect
    .poll(() =>
      editor.evaluate((element) =>
        element instanceof HTMLTextAreaElement
          ? element.value
          : element.textContent,
      ),
    )
    .toBe("Care abcdefghijklmnopqrstuvwxyz");
  await editor.press("ControlOrMeta+a");
  await editor.press("ControlOrMeta+b");
  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname ===
        `/api/v1/facility/${facilityId}/appointments/${appointment.id}/cancel/`,
  );
  await dialog.getByRole("button", { name: "Confirm", exact: true }).click();
  const response = await saved;
  expect(response.ok(), await response.text()).toBe(true);
  await page.reload();
  await expect(
    page
      .locator("strong")
      .filter({ hasText: "Care abcdefghijklmnopqrstuvwxyz" }),
  ).toBeVisible();
});
