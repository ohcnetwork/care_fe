import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import {
  FACILITY_TIME_ZONE,
  createPractitioner,
  facilityDay,
} from "tests/helper/appointments";
import { createFacility } from "tests/helper/facilitySeed";
import { createHealthcareService } from "tests/helper/scheduling";
import {
  expectAndDismissToast,
  expectEscapeRestoresFocus,
  expectToast,
  openOverlayFromMenu,
} from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

async function createQueue(page: Page, queueName: string) {
  await page.getByRole("button", { name: /create queue/i }).click();
  await page.getByRole("textbox", { name: /queue name/i }).fill(queueName);
  await page.getByRole("button", { name: /create queue/i }).click();
  await expectToast(page, /queue created successfully/i);
}

async function openQueueEditMenu(page: Page, queueName: string) {
  const row = page.getByRole("row").filter({ hasText: queueName });
  await row.getByRole("button").last().click();
  await page.getByRole("menuitem", { name: /edit queue name/i }).click();
}

/** A queue name no other test (or copy of this one) uses. */
const newQueueName = (words: number) =>
  `${faker.lorem.words(words)} ${faker.string.alphanumeric(6)}`;

test.describe("Queue Creation & Editing", () => {
  let facilityId: string;

  test.beforeEach(async ({ page }) => {
    facilityId = getFacilityId();
    // The queues of a practitioner of its own: the first queue of a day
    // becomes the practitioner's primary queue, where the shared admin's
    // walk-in tokens of the day would go.
    const practitioner = await createPractitioner();
    await page.goto(
      `/facility/${facilityId}/queues?resource_id=${practitioner.id}`,
    );
  });

  test("should create a new queue", async ({ page }) => {
    const uniqueQueueName = newQueueName(3);
    await createQueue(page, uniqueQueueName);
    await expect(
      page.getByRole("row").filter({ hasText: uniqueQueueName }),
    ).toBeVisible();
  });

  test("should edit queue name", async ({ page }) => {
    const uniqueQueueName = newQueueName(3);
    const modifiedQueueName = newQueueName(4);
    await createQueue(page, uniqueQueueName);
    await openQueueEditMenu(page, uniqueQueueName);
    const name = page.getByRole("textbox", { name: /queue name/i });
    await name.clear();
    await name.pressSequentially(modifiedQueueName);
    await expect(name).toHaveValue(modifiedQueueName);
    await page.getByRole("button", { name: /update queue/i }).click();
    await expectToast(page, /queue updated successfully/i);
    await expect(
      page.getByRole("row").filter({ hasText: modifiedQueueName }),
    ).toBeVisible();
  });

  test("should not allow creating a queue without a name", async ({ page }) => {
    await page.getByRole("button", { name: /create queue/i }).click();
    const createButton = page.getByRole("button", { name: /create queue/i });
    await expect(createButton).toBeDisabled();
  });

  test("should allow typing when editing from the queue board", async ({
    page,
  }) => {
    const queueName = newQueueName(3);
    const modifiedQueueName = newQueueName(4);
    await createQueue(page, queueName);
    const row = page.getByRole("row").filter({ hasText: queueName });
    await row.getByRole("link", { name: /^open$/i }).click();
    await page.getByRole("button", { name: /^settings$/i }).click();
    await page.getByRole("menuitem", { name: /edit queue name/i }).click();

    const name = page.getByRole("textbox", { name: /queue name/i });
    await expect(name).toHaveValue(queueName);
    await name.clear();
    await name.pressSequentially(modifiedQueueName);
    await expect(name).toHaveValue(modifiedQueueName);
    // A menu left open behind the sheet is hidden from the accessibility tree.
    await expect(page.locator('[role="menu"]')).toHaveCount(0);
    await name.press("Escape");
    await expect(name).toBeHidden();
    await page.getByRole("button", { name: /^settings$/i }).press("Enter");
    const editItem = page.getByRole("menuitem", { name: /edit queue name/i });
    await page.keyboard.press("e");
    await expect(editItem).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(name).toHaveValue(queueName);
    await expect(page.locator('[role="menu"]')).toHaveCount(0);
    await expect(name).toBeFocused();
    await name.clear();
    await name.pressSequentially(modifiedQueueName);
    await expect(name).toHaveValue(modifiedQueueName);
    await page.getByRole("button", { name: /update queue/i }).click();
    await expectToast(page, /queue updated successfully/i);
    await expect(name).toBeHidden();
    await page.getByRole("button", { name: /^settings$/i }).click();
    await page.getByRole("menuitem", { name: /edit queue name/i }).click();
    await expect(name).toHaveValue(modifiedQueueName);
    await expect(
      page.getByRole("button", { name: /update queue/i }),
    ).toBeDisabled();
  });

  test("should choose the board's assigned service points from the settings menu on the finished tab", async ({
    page,
  }) => {
    const queueName = newQueueName(3);
    const servicePoint = {
      id: faker.string.uuid(),
      name: faker.lorem.words(2),
      status: "active",
    };
    await createQueue(page, queueName);
    const boardUrl = await page
      .getByRole("row")
      .filter({ hasText: queueName })
      .getByRole("link", { name: /^open$/i })
      .getAttribute("href");

    let releaseServicePoints = () => {};
    const servicePointsHeld = new Promise<void>((resolve) => {
      releaseServicePoints = resolve;
    });
    await page.route(
      `**/facility/${facilityId}/token/sub_queue/?*`,
      async (route) => {
        await servicePointsHeld;
        await route.fulfill({ json: { count: 1, results: [servicePoint] } });
      },
    );
    // The finished tab does not load service points, so the dialog must.
    await page.goto(boardUrl!.replace(/\/ongoing$/, "/completed"));

    const settings = page.getByRole("button", { name: /^settings$/i });
    const dialog = page.getByRole("dialog", {
      name: /assigned service points/i,
    });

    await test.step("Open the dialog while service points load", async () => {
      await openOverlayFromMenu(
        page,
        settings,
        /manage service points/i,
        dialog,
      );
      await expect(dialog.getByRole("checkbox")).toHaveCount(0);
    });

    await test.step("Toggle a service point with the keyboard", async () => {
      releaseServicePoints();
      await expect(dialog.getByText(servicePoint.name)).toBeVisible();
      const checkbox = dialog.getByRole("checkbox");
      await expect(checkbox).toBeChecked();
      await checkbox.press("Space");
      await expect(checkbox).not.toBeChecked();
      // A menu left open behind the dialog would take letter and arrow keys,
      // moving focus to its items.
      await checkbox.press("e");
      await checkbox.press("ArrowDown");
      await expect(checkbox).toBeFocused();
    });

    await expectEscapeRestoresFocus(page, dialog, settings);
  });

  test("should show empty and error states in the board's assigned service points dialog", async ({
    page,
  }) => {
    const queueName = newQueueName(3);
    await createQueue(page, queueName);
    const boardUrl = await page
      .getByRole("row")
      .filter({ hasText: queueName })
      .getByRole("link", { name: /^open$/i })
      .getAttribute("href");

    let failServicePoints = false;
    await page.route(
      `**/facility/${facilityId}/token/sub_queue/?*`,
      async (route) => {
        if (failServicePoints) {
          await route.fulfill({
            status: 500,
            json: { detail: "Server error" },
          });
        } else {
          await route.fulfill({ json: { count: 0, results: [] } });
        }
      },
    );

    const settings = page.getByRole("button", { name: /^settings$/i });
    const dialog = page.getByRole("dialog", {
      name: /assigned service points/i,
    });
    for (const failed of [false, true]) {
      await test.step(
        failed ? "Request fails" : "No service points",
        async () => {
          failServicePoints = failed;
          await page.goto(boardUrl!.replace(/\/ongoing$/, "/completed"));
          await openOverlayFromMenu(
            page,
            settings,
            /manage service points/i,
            dialog,
          );
          await expect(
            dialog.getByText(
              failed
                ? "Unable to load service points."
                : "No service points found",
              { exact: true },
            ),
          ).toBeVisible();
          await expect(dialog.locator('[data-slot="skeleton"]')).toHaveCount(0);
          await expect(dialog.getByRole("checkbox")).toHaveCount(0);
        },
      );
    }
  });

  test("should not allow editing queue name when no changes made", async ({
    page,
  }) => {
    const uniqueQueueName = newQueueName(3);
    await createQueue(page, uniqueQueueName);
    await openQueueEditMenu(page, uniqueQueueName);
    const updateButton = page.getByRole("button", { name: /update queue/i });
    await expect(updateButton).toBeDisabled();
  });

  test("should not allow editing queue name when invalid", async ({ page }) => {
    const uniqueQueueName = newQueueName(3);
    await createQueue(page, uniqueQueueName);
    await openQueueEditMenu(page, uniqueQueueName);
    await page.getByRole("textbox", { name: /queue name/i }).fill("");
    await page.getByRole("button", { name: /update queue/i }).click();
    await expect(page.getByText(/queue name is required/i)).toBeVisible();
  });
});

// The queue list of a healthcare service (flows/scheduling/token/
// create-token-queue.mdx, "Create a queue for a location or a healthcare
// service" and "Set the primary queue"). A new service per test keeps the
// day's queues the test's own.
test.describe("Queues of a healthcare service", () => {
  test.use({ timezoneId: FACILITY_TIME_ZONE });

  const queueRow = (page: Page, name: string) =>
    page.getByRole("row").filter({ hasText: name });

  /** Opens the three-dot menu of a queue row (its last button, unnamed). */
  async function openRowMenu(page: Page, name: string) {
    await queueRow(page, name).getByRole("button").last().click();
    await expect(page.getByRole("menu")).toBeVisible();
  }

  test("the first queue of a day is primary, and Set as Primary moves the badge", async ({
    page,
    request,
  }) => {
    // A facility of its own: services left in the fixture facility push
    // other tests' services off its unsearched Services list.
    const { id: facilityId } = await createFacility(request);
    const service = await createHealthcareService(request, facilityId, {
      name: `Queue list service ${faker.string.alphanumeric(6)}`,
      internalType: "scheduling",
    });
    const suffix = faker.string.alphanumeric(6);
    const first = `Morning queue ${suffix}`;
    const second = `Evening queue ${suffix}`;
    const sheet = page.getByRole("dialog", { name: "Create Queue" });

    await test.step("Open the queue list from the service's Queues card", async () => {
      await page.goto(
        `/facility/${facilityId}/services/${service.id}/locations`,
      );
      await page
        .getByRole("link", { name: /^Queues Manage token queues/ })
        .click();
      // The list opens on today.
      await expect(page).toHaveURL(
        new RegExp(`/services/${service.id}/queues\\?.*date=${facilityDay()}`),
      );
      // A service's queue list has no practitioner picker.
      await expect(
        page.getByText("Selected practitioner", { exact: true }),
      ).toHaveCount(0);
      await expect(
        page.getByText("No queues found", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText(
          "No token queues have been created yet. Create your first queue to get started.",
        ),
      ).toBeVisible();
    });

    await test.step("The first queue of the day becomes primary", async () => {
      await page.getByRole("button", { name: "Create First Queue" }).click();
      await sheet.getByRole("textbox", { name: "Queue Name" }).fill(first);
      await sheet.getByRole("button", { name: "Create Queue" }).click();
      await expectAndDismissToast(page, "Queue created successfully");
      await expect(
        queueRow(page, first).getByText("Primary", { exact: true }),
      ).toBeVisible();
    });

    await test.step("Another queue of the same day is not primary", async () => {
      await page
        .getByRole("button", { name: "Create Queue", exact: true })
        .click();
      await sheet.getByRole("textbox", { name: "Queue Name" }).fill(second);
      await sheet.getByRole("button", { name: "Create Queue" }).click();
      await expectToast(page, "Queue created successfully");
      await expect(queueRow(page, second)).toBeVisible();
      await expect(
        queueRow(page, second).getByText("Primary", { exact: true }),
      ).toHaveCount(0);
    });

    await test.step("Set as Primary moves the badge at once", async () => {
      await openRowMenu(page, first);
      await expect(
        page.getByRole("menuitem", { name: "Set as Primary" }),
      ).toBeDisabled();
      await page.keyboard.press("Escape");
      // A menu still closing would offer a second Set as Primary.
      await expect(page.getByRole("menu")).toBeHidden();
      await openRowMenu(page, second);
      await page.getByRole("menuitem", { name: "Set as Primary" }).click();
      await expect(
        queueRow(page, second).getByText("Primary", { exact: true }),
      ).toBeVisible();
      await expect(
        queueRow(page, first).getByText("Primary", { exact: true }),
      ).toHaveCount(0);
    });

    await test.step("The new primary queue stays after a reload", async () => {
      await page.reload();
      await expect(
        queueRow(page, second).getByText("Primary", { exact: true }),
      ).toBeVisible();
      await expect(
        queueRow(page, first).getByText("Primary", { exact: true }),
      ).toHaveCount(0);
      await openRowMenu(page, second);
      await expect(
        page.getByRole("menuitem", { name: "Set as Primary" }),
      ).toBeDisabled();
    });
  });

  test("Create Queue is disabled for a past date", async ({
    page,
    request,
  }) => {
    // A facility of its own: services left in the fixture facility push
    // other tests' services off its unsearched Services list.
    const { id: facilityId } = await createFacility(request);
    const service = await createHealthcareService(request, facilityId, {
      name: `Queue list service ${faker.string.alphanumeric(6)}`,
      internalType: "scheduling",
    });
    const listPath = `/facility/${facilityId}/services/${service.id}/queues`;

    await page.goto(`${listPath}?date=${facilityDay(-1)}`);
    await expect(
      page.getByText("No queues found", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Create First Queue" }),
    ).toBeDisabled();
    await expect(
      page.getByRole("button", { name: "Create Queue", exact: true }),
    ).toBeDisabled();

    await page.goto(`${listPath}?date=${facilityDay()}`);
    await expect(
      page.getByText("No queues found", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Create First Queue" }),
    ).toBeEnabled();
    await expect(
      page.getByRole("button", { name: "Create Queue", exact: true }),
    ).toBeEnabled();
  });
});
