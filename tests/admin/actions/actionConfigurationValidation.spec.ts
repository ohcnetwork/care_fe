import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import {
  createActionConfiguration,
  deleteActionConfiguration,
  getActionConfiguration,
  logMessageStep,
  patientNameCondition,
} from "tests/helper/actionConfigurations";
import { getFieldErrorMessage } from "tests/helper/error";
import { pickActionInstruction } from "tests/helper/questionnaireStudio";
import { apiBaseUrl } from "tests/helper/questionnaireV2";
import { expectToast } from "tests/helper/ui";

/**
 * The action configuration form's rules
 * (flows/platform/action/create-an-action-configuration.mdx and
 * edit-or-delete-an-action-configuration.mdx): what Save refuses, what the
 * list shows, what the editor locks, the unsaved-changes and delete prompts,
 * and that only superusers reach the pages.
 *
 * Configurations run on every booking in the instance: each one made here
 * has a condition no real patient matches and is deleted in `finally`.
 */

test.use({ storageState: "tests/.auth/user.json" });

const CONFIG_PATH = "/api/v1/action_configuration/";

/** Records the writes (POST/PUT/DELETE) the page sends for configurations. */
function trackWrites(page: Page): string[] {
  const writes: string[] = [];
  page.on("request", (request) => {
    if (
      request.method() !== "GET" &&
      new URL(request.url()).pathname.startsWith(CONFIG_PATH)
    ) {
      writes.push(`${request.method()} ${new URL(request.url()).pathname}`);
    }
  });
  return writes;
}

/** A condition no patient matches, so the configuration never runs. */
const neverCondition = () =>
  patientNameCondition(`Nobody ${faker.string.uuid()}`);

test.describe("Action configuration form rules", () => {
  test("save refuses an empty name and an action without a step, and the list shows the description and on-demand flag", async ({
    page,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const name = `Validation actions ${stamp}`;
    const description = `Checks the form rules ${stamp}`;
    const condition = neverCondition();
    const writes = trackWrites(page);
    let createdId: string | undefined;

    try {
      await page.goto("/admin/actions/new");
      const nameField = page.getByRole("textbox", { name: "Name" });
      const save = page.getByRole("button", { name: "Save", exact: true });

      await test.step("An empty name is refused", async () => {
        await save.click();
        await expect(getFieldErrorMessage(nameField)).toHaveText(
          "This field is required",
        );
        expect(writes).toEqual([]);
      });

      await test.step("An action without a step is refused and opened", async () => {
        await nameField.fill(name);
        await page
          .getByRole("textbox", { name: "Description" })
          .fill(description);
        await page
          .getByRole("switch", { name: "Can be run on demand" })
          .click();
        await page
          .getByRole("button", { name: "Add action", exact: true })
          .click();
        const addInstruction = page.getByRole("button", {
          name: "Add instruction",
        });
        await expect(addInstruction).toBeVisible();
        // Close the card, so Save has to open it again.
        await page
          .getByRole("button", { name: "Action 1", exact: true })
          .click();
        await expect(addInstruction).toBeHidden();
        await save.click();
        await expectToast(page, "An action needs at least one step");
        await expect(addInstruction).toBeVisible();
        await expect(getFieldErrorMessage(nameField)).toHaveCount(0);
        expect(writes).toEqual([]);
      });

      await test.step("A complete action saves", async () => {
        await page.getByRole("button", { name: "Edit as expression" }).click();
        await page
          .getByRole("textbox", { name: "Expression", exact: true })
          .fill(condition);
        await page.getByRole("button", { name: "Add instruction" }).click();
        await pickActionInstruction(
          page.getByRole("combobox", { name: "Instruction" }),
          "Log a message (test)",
        );
        await page
          .getByRole("textbox", { name: "Message" })
          .fill(`Validation message ${stamp}`);
        const created = page.waitForResponse(
          (response) =>
            new URL(response.url()).pathname === CONFIG_PATH &&
            response.request().method() === "POST",
        );
        await save.click();
        const response = await created;
        expect(response.status()).toBe(200);
        createdId = ((await response.json()) as { id: string }).id;
        await expectToast(page, "Action configuration created");
        await expect(page).toHaveURL(/\/admin\/actions$/);
        expect(await getActionConfiguration(createdId)).toMatchObject({
          name,
          description,
          performable: true,
          action_context: "APPOINTMENT",
          actions: [
            {
              condition,
              instructions: [
                {
                  slug: "logging",
                  params: { message: `Validation message ${stamp}` },
                },
              ],
            },
          ],
        });
      });

      await test.step("The list shows the description under the name, and Yes for on demand", async () => {
        const row = page.getByRole("row").filter({
          has: page.getByRole("link", { name, exact: true }),
        });
        await expect(row).toBeVisible();
        const cells = row.getByRole("cell");
        await expect(cells.nth(0)).toHaveText(`${name}${description}`);
        await expect(cells.nth(1)).toHaveText("Appointments");
        await expect(cells.nth(2)).toHaveText("1 action");
        await expect(cells.nth(3)).toHaveText("Yes");
      });

      await test.step("With nothing to list, the page says so", async () => {
        await page.route(`**${CONFIG_PATH}?*`, (route) =>
          route.fulfill({ json: { count: 0, results: [] } }),
        );
        await page.reload();
        await expect(
          page.getByText("No action configurations yet", { exact: true }),
        ).toBeVisible();
        await expect(
          page.getByText(
            "Create one to run actions when an appointment is booked.",
          ),
        ).toBeVisible();
        await expect(page.getByRole("table")).toHaveCount(0);
      });
    } finally {
      if (createdId) await deleteActionConfiguration(createdId);
    }
  });

  test("the editor locks the context, names the authors and guards unsaved edits", async ({
    page,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const name = `Editor rules ${stamp}`;
    const message = `Editor message ${stamp}`;
    const configuration = await createActionConfiguration({
      name,
      description: "Editor rules fixture",
      performable: true,
      condition: neverCondition(),
      steps: [logMessageStep(message)],
    });
    const writes = trackWrites(page);
    const save = page.getByRole("button", { name: "Save", exact: true });

    try {
      await page.goto(`/admin/actions/${configuration.id}`);

      await test.step("Context and on-demand are fixed, and the authors are named", async () => {
        await expect(
          page.getByRole("heading", { name, exact: true }),
        ).toBeVisible();
        await expect(
          page.getByText(
            "The context and the on-demand setting are fixed once created.",
          ),
        ).toBeVisible();
        await expect(
          page.getByText("Appointments", { exact: true }),
        ).toBeVisible();
        await expect(
          page.getByText("On demand", { exact: true }),
        ).toBeVisible();
        await expect(
          page.getByRole("combobox", { name: "Runs for" }),
        ).toHaveCount(0);
        await expect(
          page.getByRole("switch", { name: "Can be run on demand" }),
        ).toHaveCount(0);
        for (const label of ["Created By", "Last updated by"]) {
          await expect(
            page.getByText(label, { exact: true }).locator(".."),
          ).toContainText("admin");
        }
        await expect(save).toBeDisabled();
      });

      await test.step("Delete asks first; Cancel keeps the configuration", async () => {
        await page.getByRole("button", { name: "Delete", exact: true }).click();
        const dialog = page.getByRole("alertdialog", {
          name: "Delete this configuration?",
        });
        await expect(dialog).toContainText(
          `“${name}” stops running. Records it already acted on are not changed.`,
        );
        await dialog.getByRole("button", { name: "Cancel" }).click();
        await expect(dialog).toHaveCount(0);
        await page.reload();
        await expect(
          page.getByRole("heading", { name, exact: true }),
        ).toBeVisible();
        expect(await getActionConfiguration(configuration.id)).toBeDefined();
      });

      await test.step("Every action card starts closed, and opening one closes the other", async () => {
        const messageField = page.getByRole("textbox", { name: "Message" });
        await expect(messageField).toHaveCount(0);
        await page
          .getByRole("button", { name: "Action 1", exact: true })
          .click();
        await expect(messageField).toHaveValue(message);
        await page
          .getByRole("button", { name: "Add action", exact: true })
          .click();
        await expect(
          page.getByRole("button", { name: "Add instruction" }),
        ).toBeVisible();
        await expect(messageField).toHaveCount(0);
        await expect(save).toBeEnabled();
      });

      await test.step("A name over 254 characters is refused", async () => {
        const nameField = page.getByRole("textbox", { name: "Name" });
        await nameField.fill("n".repeat(255));
        await save.click();
        await expect(getFieldErrorMessage(nameField)).toHaveText(
          "Maximum 254 characters are allowed",
        );
        expect(writes).toEqual([]);
      });

      await test.step("Leaving with unsaved changes asks first", async () => {
        const back = page.getByRole("link", { name: "Back", exact: true });
        const prompts: string[] = [];
        page.once("dialog", (dialog) => {
          prompts.push(dialog.message());
          void dialog.dismiss();
        });
        await back.click();
        await expect
          .poll(() => prompts)
          .toEqual(["You have unsaved changes. Leave without saving?"]);
        await expect(page).toHaveURL(
          new RegExp(`/admin/actions/${configuration.id}$`),
        );
        await expect(page.getByRole("textbox", { name: "Name" })).toHaveValue(
          "n".repeat(255),
        );

        page.once("dialog", (dialog) => void dialog.accept());
        await back.click();
        await expect(page).toHaveURL(/\/admin\/actions$/);
        expect(writes).toEqual([]);
        const stored = await getActionConfiguration(configuration.id);
        expect(stored?.name).toBe(name);
        expect(stored?.actions).toHaveLength(1);
      });
    } finally {
      await deleteActionConfiguration(configuration.id);
    }
  });
});

test.describe("Action configurations for non-superusers", () => {
  test.use({ storageState: "tests/.auth/facilityAdmin.json" });

  test("a facility admin cannot reach action configurations, and the API refuses a save", async ({
    page,
  }) => {
    const configuration = await createActionConfiguration({
      name: `Superuser only ${faker.string.alphanumeric(8)}`,
      condition: neverCondition(),
      steps: [logMessageStep("Never shown")],
    });
    let strayId: string | undefined;

    try {
      await test.step("The home page has no Admin Dashboard", async () => {
        await page.goto("/");
        await expect(
          page.getByRole("tablist", { name: "Dashboard sections" }),
        ).toBeVisible();
        await expect(
          page.getByRole("link", { name: "Admin Dashboard" }),
        ).toHaveCount(0);
      });

      for (const path of [
        "/admin/actions",
        "/admin/actions/new",
        `/admin/actions/${configuration.id}`,
      ]) {
        await test.step(`${path} is not found`, async () => {
          await page.goto(path);
          await expect(
            page.getByRole("heading", { name: "Page Not Found" }),
          ).toBeVisible();
          await expect(
            page.getByRole("heading", { name: "Actions" }),
          ).toHaveCount(0);
          await expect(
            page.getByRole("heading", { name: configuration.name }),
          ).toHaveCount(0);
        });
      }

      await test.step("Saving through the API is refused", async () => {
        const result = await page.evaluate(
          async ({ url, body }) => {
            const response = await fetch(url, {
              method: "POST",
              headers: {
                Authorization: `Bearer ${localStorage.getItem("care_access_token")}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify(body),
            });
            return { status: response.status, text: await response.text() };
          },
          {
            url: `${apiBaseUrl()}${CONFIG_PATH}`,
            body: {
              name: `Refused ${faker.string.alphanumeric(8)}`,
              description: "",
              performable: false,
              action_context: "APPOINTMENT",
              facility: null,
              actions: [
                {
                  condition: neverCondition(),
                  instructions: [logMessageStep("Never shown")],
                },
              ],
            },
          },
        );
        if (result.status === 200) {
          strayId = (JSON.parse(result.text) as { id: string }).id;
        }
        expect(result.status).toBe(403);
        expect(result.text).toContain(
          "You are not authorized to create an action configuration without a facility",
        );
      });
    } finally {
      if (strayId) await deleteActionConfiguration(strayId);
      await deleteActionConfiguration(configuration.id);
    }
  });
});
