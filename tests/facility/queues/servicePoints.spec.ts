import { faker } from "@faker-js/faker";
import { expect, test, type Locator, type Page } from "@playwright/test";

import { FACILITY_TIME_ZONE } from "tests/helper/appointments";
import { createFacility } from "tests/helper/facilitySeed";
import {
  createQueueBoard,
  queueColumn,
  servicePointSection,
  servicePointsSelector,
} from "tests/helper/queueBoard";
import { createHealthcareService } from "tests/helper/scheduling";
import { expectAndDismissToast } from "tests/helper/ui";

// Setting up service points (flows/scheduling/token/set-up-service-points.mdx)
// from the Service Points panel of a queue list, on the real backend. Each
// test uses a new healthcare service, so the panel lists only its own.
test.use({
  storageState: "tests/.auth/user.json",
  timezoneId: FACILITY_TIME_ZONE,
});

/** The **Service Points** panel of the queue list. */
const servicePointsPanel = (page: Page) =>
  page.getByText(/^Service Points - \d+$/).locator("xpath=../../../..");

/**
 * The icon buttons in the panel's header, which have no accessible name: the
 * gear (Manage service points, only when there is one) and the plus button.
 */
const panelHeaderButtons = (page: Page) =>
  servicePointsPanel(page).locator("xpath=./div[1]").getByRole("button");

/** A service point's card in the panel or the Manage service points sheet. */
const servicePointCard = (scope: Locator, name: string) =>
  scope.locator('[data-slot="card"]').filter({
    has: scope.page().getByText(name, { exact: true }),
  });

test.describe("Service points", () => {
  test("adds a service point for a resource", async ({ page, request }) => {
    // A facility of its own: services left in the fixture facility push
    // other tests' services off its unsearched Services list.
    const { id: facilityId } = await createFacility(request);
    const service = await createHealthcareService(request, facilityId, {
      name: `Service point service ${faker.string.alphanumeric(6)}`,
      internalType: "scheduling",
    });
    const name = `Room ${faker.string.alphanumeric(8)}`;
    const inactiveName = `Room ${faker.string.alphanumeric(8)}`;
    await page.goto(`/facility/${facilityId}/services/${service.id}/queues`);

    const panel = servicePointsPanel(page);
    const sheet = page.getByRole("dialog", { name: "Add Service Point" });
    const nameField = sheet.getByRole("textbox", {
      name: "Service Point Name",
    });

    await test.step("A resource without service points shows the empty state", async () => {
      await expect(
        page.getByText("Service Points - 0", { exact: true }),
      ).toBeVisible();
      await expect(
        panel.getByText("No service points found", { exact: true }),
      ).toBeVisible();
      await expect(
        panel.getByText(
          "No service points have been created yet. Create your first service point to get started.",
        ),
      ).toBeVisible();
      // Only the plus button: the gear shows once there is a service point.
      await expect(panelHeaderButtons(page)).toHaveCount(1);
    });

    await test.step("Cancel closes the form without saving", async () => {
      await panelHeaderButtons(page).last().click();
      await expect(sheet).toBeVisible();
      await expect(
        sheet.getByText("Create a new service point for token management"),
      ).toBeVisible();
      await nameField.fill(name);
      await sheet.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(sheet).toBeHidden();
      await expect(
        page.getByText("Service Points - 0", { exact: true }),
      ).toBeVisible();
    });

    await test.step("The name is required and the status starts as Active", async () => {
      await panel
        .getByRole("button", { name: "Add First Service Point" })
        .click();
      await expect(nameField).toHaveValue("");
      await expect(
        sheet.getByRole("radio", { name: "Active", exact: true }),
      ).toBeChecked();
      await expect(
        sheet.getByRole("radio", { name: "Inactive" }),
      ).not.toBeChecked();
      await sheet.getByRole("button", { name: "Create", exact: true }).click();
      await expect(
        sheet.getByText("Service point name is required", { exact: true }),
      ).toBeVisible();
      await expect(sheet).toBeVisible();
    });

    await test.step("Create adds it to the panel as Active", async () => {
      await nameField.fill(name);
      await sheet.getByRole("button", { name: "Create", exact: true }).click();
      await expectAndDismissToast(page, "Service point created successfully");
      await expect(sheet).toBeHidden();
      await expect(
        page.getByText("Service Points - 1", { exact: true }),
      ).toBeVisible();
      await expect(
        servicePointCard(panel, name).getByText("Active", { exact: true }),
      ).toBeVisible();
      await expect(panelHeaderButtons(page)).toHaveCount(2);
    });

    await test.step("A service point can also start as Inactive", async () => {
      await panelHeaderButtons(page).last().click();
      await nameField.fill(inactiveName);
      await sheet.getByRole("radio", { name: "Inactive" }).click();
      await sheet.getByRole("button", { name: "Create", exact: true }).click();
      await expectAndDismissToast(page, "Service point created successfully");
      await expect(
        servicePointCard(panel, inactiveName).getByText("Inactive", {
          exact: true,
        }),
      ).toBeVisible();
    });

    await test.step("Both stay after a reload", async () => {
      await page.reload();
      await expect(
        page.getByText("Service Points - 2", { exact: true }),
      ).toBeVisible();
      await expect(
        servicePointCard(panel, name).getByText("Active", { exact: true }),
      ).toBeVisible();
      await expect(
        servicePointCard(panel, inactiveName).getByText("Inactive", {
          exact: true,
        }),
      ).toBeVisible();
    });
  });

  test("renames and deactivates service points; the board offers only active ones", async ({
    page,
    request,
  }) => {
    const board = await createQueueBoard(request, { categories: 0 });
    const [roomOne, roomTwo] = board.servicePoints;
    const renamed = `Renamed room ${faker.string.alphanumeric(6)}`;
    await page.goto(board.listPath);
    const panel = servicePointsPanel(page);
    await expect(
      page.getByText("Service Points - 2", { exact: true }),
    ).toBeVisible();

    await panelHeaderButtons(page).first().click();
    const sheet = page.getByRole("dialog", { name: "Manage service points" });
    await expect(sheet.getByText("2 service points available")).toBeVisible();
    const editing = sheet.locator('[data-slot="card"]').filter({
      has: page.getByRole("textbox"),
    });
    const save = editing.getByRole("button", { name: "Save Changes" });

    await test.step("Save Changes waits for a change and a name", async () => {
      await servicePointCard(sheet, roomTwo.name).getByRole("button").click();
      const nameField = editing.getByRole("textbox");
      await expect(nameField).toHaveValue(roomTwo.name);
      await expect(
        editing.getByRole("radio", { name: "Active", exact: true }),
      ).toBeChecked();
      await expect(save).toBeDisabled();
      await nameField.fill("");
      await expect(save).toBeDisabled();
      await nameField.fill(roomTwo.name);
      await expect(save).toBeDisabled();
    });

    await test.step("Setting it Inactive saves", async () => {
      await editing.getByRole("radio", { name: "Inactive" }).click();
      await expect(save).toBeEnabled();
      await save.click();
      await expectAndDismissToast(page, "Service point updated successfully");
      await expect(editing).toHaveCount(0);
      await expect(
        servicePointCard(sheet, roomTwo.name).getByText("Inactive", {
          exact: true,
        }),
      ).toBeVisible();
    });

    await test.step("A new name saves", async () => {
      await servicePointCard(sheet, roomOne.name).getByRole("button").click();
      await editing.getByRole("textbox").fill(renamed);
      await save.click();
      await expectAndDismissToast(page, "Service point updated successfully");
      await expect(
        servicePointCard(sheet, renamed).getByText("Active", { exact: true }),
      ).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(sheet).toBeHidden();
    });

    await test.step("The panel shows the changes", async () => {
      await expect(
        servicePointCard(panel, renamed).getByText("Active", { exact: true }),
      ).toBeVisible();
      await expect(
        servicePointCard(panel, roomTwo.name).getByText("Inactive", {
          exact: true,
        }),
      ).toBeVisible();
      await expect(servicePointCard(panel, roomOne.name)).toHaveCount(0);
    });

    await test.step("The queue board offers only the active service point", async () => {
      await page.goto(board.path());
      await expect(servicePointSection(page, renamed)).toBeVisible();
      await expect(
        queueColumn(page, "Called + Now Serving").getByText(roomTwo.name, {
          exact: true,
        }),
      ).toHaveCount(0);
      await servicePointsSelector(page).click();
      await expect(page.getByRole("menuitemcheckbox")).toHaveText([renamed]);
    });
  });
});
