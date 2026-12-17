import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import {
  createPolicy,
  policyDose,
  TEST_VACCINE,
} from "tests/helper/immunization";
import { pickCode, VACCINE_DISPLAY } from "tests/helper/immunizationUi";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

/**
 * Facility immunization policies against the real policy API: create, edit,
 * the read-only cases and the list states. care-fac-admin holds Facility
 * Admin in the facility's root organization (Can Create Immunization
 * Policy); care-nurse holds Nurse there (Can Read Immunization Policy only).
 * Policies are named with a per-test token, so a search finds only them.
 */

const POLICY_PATH = "/api/v1/immunization/policy/";

function listPath(facilityId: string) {
  return `/facility/${facilityId}/settings/immunization-policies`;
}

function policyRow(page: Page, name: string) {
  return page.getByRole("row").filter({
    has: page.getByRole("link", { name, exact: true }),
  });
}

async function searchPolicies(page: Page, text: string) {
  await page
    .getByRole("textbox", { name: "Search policies by name", exact: true })
    .fill(text);
  await expect
    .poll(() => new URL(page.url()).searchParams.get("name"))
    .toBe(text);
}

/** The badge next to the editor's title. */
function titleWithBadge(page: Page, title: string) {
  return page
    .getByRole("heading", { name: title, exact: true, level: 1 })
    .locator("..");
}

/** A facility policy of one group holding one Hepatitis B dose. */
function oneDoseGroup() {
  return {
    is_group: true,
    codes: [],
    children: [policyDose({ dose_number: "1", series_number: "1" })],
  };
}

test.describe("Facility immunization policies as Facility Admin", () => {
  test.use({ storageState: "tests/.auth/facilityAdmin.json" });

  let facilityId: string;
  let token: string;

  test.beforeEach(() => {
    facilityId = getFacilityId();
    token = `E2E ${faker.string.alphanumeric(10)}`;
  });

  test("facility admin creates a grouped policy and sees it first in the list with Facility scope", async ({
    page,
  }) => {
    const earlier = await createPolicy(facilityId, oneDoseGroup(), {
      name: `${token} earlier policy`,
    });
    const name = `${token} Hepatitis B adult series`;
    const description = "Three doses for adults without immunity";

    await test.step("Open Immunization policies from the Clinical settings", async () => {
      await page.goto(`/facility/${facilityId}/settings/general`);
      await page
        .getByRole("link", { name: "Immunization policies", exact: true })
        .click();
      await expect(page).toHaveURL(listPath(facilityId));
      await expect(
        page.getByRole("heading", {
          name: "Immunization policies",
          exact: true,
          level: 1,
        }),
      ).toBeVisible();
      await expect(
        page.getByText("Facility templates and shared instance policies.", {
          exact: true,
        }),
      ).toBeVisible();
    });

    await test.step("Start a new policy with the Facility badge", async () => {
      await page.getByRole("link", { name: "New policy", exact: true }).click();
      await expect(page).toHaveURL(`${listPath(facilityId)}/new`);
      await expect(
        titleWithBadge(page, "New immunization policy").getByText("Facility", {
          exact: true,
        }),
      ).toBeVisible();
    });

    await test.step("An empty policy is refused with the field messages", async () => {
      await page.getByRole("button", { name: "Save policy" }).click();
      const alert = page
        .getByRole("alert")
        .filter({ hasText: "Check the policy before saving" });
      await expect(alert).toContainText(
        "Review the highlighted fields, including recommendations inside groups.",
      );
      await expect(
        page.getByText("This field is required", { exact: true }),
      ).toBeVisible();
      await expect(
        page
          .getByRole("group", { name: "Recommendation template", exact: true })
          .getByRole("alert"),
      ).toHaveText("Select at least one vaccine code.");
      await expect(page).toHaveURL(`${listPath(facilityId)}/new`);
    });

    await test.step("Fill the name and build a group of two doses", async () => {
      await page.getByRole("textbox", { name: "Policy name" }).fill(name);
      await page
        .getByRole("textbox", { name: "Description", exact: true })
        .fill(description);
      const root = page.getByRole("group", {
        name: "Recommendation template",
        exact: true,
      });
      await root.getByRole("combobox", { name: "Type", exact: true }).click();
      await page.getByRole("option", { name: "Group", exact: true }).click();
      await root.getByRole("button", { name: "Add recommendation" }).click();

      const first = page.getByRole("group", {
        name: "Recommendation 1",
        exact: true,
      });
      const addVaccine = first.getByRole("combobox", {
        name: "Add vaccine code",
        exact: true,
      });
      await pickCode(page, addVaccine, VACCINE_DISPLAY.hepatitisB);
      // Picking a code that is already in the list does not add it again.
      await pickCode(page, addVaccine, VACCINE_DISPLAY.hepatitisB);
      await expect(
        first.getByRole("button", {
          name: `Remove ${VACCINE_DISPLAY.hepatitisB}`,
          exact: true,
        }),
      ).toHaveCount(1);
      await first
        .getByRole("textbox", { name: "Series", exact: true })
        .fill("Hepatitis B adult");
      await first
        .getByRole("textbox", { name: "Dose number", exact: true })
        .fill("1");
      await first
        .getByRole("textbox", { name: "Doses in series", exact: true })
        .fill("2");
      await first
        .getByRole("spinbutton", { name: "Due offset (days)", exact: true })
        .fill("0");

      await page
        .getByRole("button", {
          name: "Duplicate Recommendation 1",
          exact: true,
        })
        .click();
      const second = page.getByRole("group", {
        name: "Recommendation 2",
        exact: true,
      });
      await second
        .getByRole("textbox", { name: "Dose number", exact: true })
        .fill("2");
      await second
        .getByRole("spinbutton", { name: "Due offset (days)", exact: true })
        .fill("30");
      await expect(
        page.getByText("Unsaved changes", { exact: true }),
      ).toBeVisible();
    });

    await test.step("Save shows the toast and the policy first in the list", async () => {
      await page.getByRole("button", { name: "Save policy" }).click();
      await expectToast(page, "Immunization policy created");
      await expect(page).toHaveURL(listPath(facilityId));
      const row = policyRow(page, name);
      await expect(row).toContainText(description);
      await expect(row.getByRole("cell").nth(1)).toHaveText(
        VACCINE_DISPLAY.hepatitisB,
      );
      // Groups are not counted: two recommendations.
      await expect(row.getByRole("cell").nth(2)).toHaveText("2");
      await expect(row.getByRole("cell").nth(3)).toHaveText("Facility");
    });

    await test.step("The new policy lists before the earlier one, also after a reload", async () => {
      await searchPolicies(page, token);
      const rows = page.getByRole("row").filter({ hasText: token });
      await expect(rows).toHaveCount(2);
      await expect(rows.nth(0)).toContainText(name);
      await expect(rows.nth(1)).toContainText(earlier.name);
      await page.reload();
      await expect(rows).toHaveCount(2);
      await expect(rows.nth(0)).toContainText(name);
      await expect(rows.nth(0).getByRole("cell").nth(3)).toHaveText("Facility");
    });
  });

  test("group type and remove guards in the editor", async ({ page }) => {
    await page.goto(`${listPath(facilityId)}/new`);
    const root = page.getByRole("group", {
      name: "Recommendation template",
      exact: true,
    });
    const outline = page.getByRole("navigation", {
      name: "Recommendations",
      exact: true,
    });
    await root.getByRole("combobox", { name: "Type", exact: true }).click();
    await page.getByRole("option", { name: "Group", exact: true }).click();
    await root.getByRole("button", { name: "Add recommendation" }).click();
    await outline
      .getByRole("button", {
        name: "Select Recommendation template",
        exact: true,
      })
      .click();

    await test.step("A group with items cannot become a recommendation", async () => {
      await expect(
        root.getByText(
          "Remove the items in this group before changing it to a single recommendation.",
          { exact: true },
        ),
      ).toBeVisible();
      await root.getByRole("combobox", { name: "Type", exact: true }).click();
      await expect(
        page.getByRole("option", { name: "Recommendation", exact: true }),
      ).toHaveAttribute("aria-disabled", "true");
      // Keep Group: choosing it again closes the list.
      await page.getByRole("option", { name: "Group", exact: true }).click();
      await expect(
        page.getByRole("option", { name: "Group", exact: true }),
      ).toBeHidden();
      // The template root cannot be copied or removed.
      await expect(
        page.getByRole("button", { name: /^Duplicate / }),
      ).toHaveCount(0);
      await expect(page.getByRole("button", { name: /^Remove / })).toHaveCount(
        0,
      );
    });

    await test.step("Removing an item asks for confirmation", async () => {
      await outline
        .getByRole("button", { name: "Select Recommendation 1", exact: true })
        .click();
      const remove = page.getByRole("button", {
        name: "Remove Recommendation 1",
        exact: true,
      });
      await remove.click();
      const confirm = page.getByRole("alertdialog", {
        name: "Remove Recommendation 1",
      });
      await expect(confirm).toContainText(
        "This removes the item and all recommendations inside it from the template. Save the policy to apply the change.",
      );
      await confirm
        .getByRole("button", { name: "Cancel", exact: true })
        .click();
      await expect(
        outline.getByRole("button", {
          name: "Select Recommendation 1",
          exact: true,
        }),
      ).toBeVisible();
      await remove.click();
      await confirm
        .getByRole("button", { name: "Remove", exact: true })
        .click();
      await expect(
        outline.getByRole("button", {
          name: "Select Recommendation 1",
          exact: true,
        }),
      ).toHaveCount(0);
      await expect(
        outline.getByRole("button", {
          name: "Select Recommendation template",
          exact: true,
        }),
      ).toContainText("0 items in group");
    });

    await test.step("An empty group can change back to a recommendation", async () => {
      await expect(
        root.getByText(
          "Remove the items in this group before changing it to a single recommendation.",
        ),
      ).toHaveCount(0);
      await root.getByRole("combobox", { name: "Type", exact: true }).click();
      await page
        .getByRole("option", { name: "Recommendation", exact: true })
        .click();
      await expect(
        root.getByRole("combobox", { name: "Type", exact: true }),
      ).toHaveText("Recommendation");
      await expect(
        root.getByRole("button", { name: "Add recommendation" }),
      ).toHaveCount(0);
    });
  });

  test("a failed save keeps the edits", async ({ page }) => {
    const name = `${token} retry policy`;
    let failSave = true;
    await page.route(
      (url) => url.pathname === POLICY_PATH,
      (route) =>
        route.request().method() === "POST" && failSave
          ? route.fulfill({
              status: 500,
              json: { detail: "Internal server error" },
            })
          : route.fallback(),
    );
    await page.goto(`${listPath(facilityId)}/new`);
    await page.getByRole("textbox", { name: "Policy name" }).fill(name);
    const root = page.getByRole("group", {
      name: "Recommendation template",
      exact: true,
    });
    await pickCode(
      page,
      root.getByRole("combobox", { name: "Add vaccine code", exact: true }),
      VACCINE_DISPLAY.hepatitisB,
    );

    await test.step("The refused save shows the error and keeps every value", async () => {
      const save = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === POLICY_PATH &&
          response.request().method() === "POST",
      );
      await page.getByRole("button", { name: "Save policy" }).click();
      expect((await save).status()).toBe(500);
      await expect(
        page
          .getByRole("alert")
          .filter({ hasText: "The policy could not be saved." }),
      ).toContainText(
        "The policy could not be saved. Your changes are still here. Please try again.",
      );
      await expect(page).toHaveURL(`${listPath(facilityId)}/new`);
      await expect(
        page.getByRole("textbox", { name: "Policy name" }),
      ).toHaveValue(name);
      await expect(
        root.getByText(VACCINE_DISPLAY.hepatitisB, { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText("Unsaved changes", { exact: true }),
      ).toBeVisible();
    });

    await test.step("Saving again creates the policy", async () => {
      failSave = false;
      await page.getByRole("button", { name: "Save policy" }).click();
      await expectToast(page, "Immunization policy created");
      await expect(page).toHaveURL(listPath(facilityId));
      await searchPolicies(page, token);
      const rows = page.getByRole("row").filter({ hasText: token });
      await expect(rows).toHaveCount(1);
      await expect(rows.getByRole("cell").nth(2)).toHaveText("1");
      await expect(rows.getByRole("cell").nth(3)).toHaveText("Facility");
    });
  });

  test("editing a facility policy warns before leaving and saves", async ({
    page,
  }) => {
    const policy = await createPolicy(facilityId, oneDoseGroup(), {
      name: `${token} Td booster`,
      description: "One booster dose",
    });
    const changed = "One Td booster dose for adults every 10 years";

    await test.step("Open the policy from the list", async () => {
      await page.goto(listPath(facilityId));
      await searchPolicies(page, token);
      await expect(policyRow(page, policy.name)).toContainText(
        "One booster dose",
      );
      await page.getByRole("link", { name: policy.name, exact: true }).click();
      await expect(page).toHaveURL(`${listPath(facilityId)}/${policy.id}`);
      await expect(
        titleWithBadge(page, policy.name).getByText("Facility", {
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Save policy" }),
      ).toBeDisabled();
      await expect(
        page.getByRole("textbox", { name: "Description", exact: true }),
      ).toHaveValue("One booster dose");
    });

    await test.step("Leaving with unsaved changes asks first", async () => {
      await page
        .getByRole("textbox", { name: "Description", exact: true })
        .fill(changed);
      await expect(
        page.getByText("Unsaved changes", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Save policy" }),
      ).toBeEnabled();
      // The browser's confirm blocks the click until it is answered.
      const prompts: string[] = [];
      page.once("dialog", async (dialog) => {
        prompts.push(dialog.message());
        await dialog.dismiss();
      });
      await page
        .getByRole("main")
        .getByRole("link", {
          name: "Immunization policies",
          exact: true,
          disabled: false,
        })
        .click();
      await expect
        .poll(() => prompts)
        .toEqual(["You have unsaved changes. Leave without saving?"]);
      await expect(page).toHaveURL(`${listPath(facilityId)}/${policy.id}`);
      await expect(
        page.getByRole("textbox", { name: "Description", exact: true }),
      ).toHaveValue(changed);
    });

    await test.step("Save shows the toast and the new description in the list", async () => {
      await page.getByRole("button", { name: "Save policy" }).click();
      await expectToast(page, "Immunization policy updated");
      await expect(page).toHaveURL(listPath(facilityId));
      await searchPolicies(page, token);
      await expect(policyRow(page, policy.name)).toContainText(changed);
      await page.reload();
      await expect(policyRow(page, policy.name)).toContainText(changed);
    });

    await test.step("The saved policy opens with the change and Save disabled", async () => {
      await page.getByRole("link", { name: policy.name, exact: true }).click();
      await expect(
        page.getByRole("textbox", { name: "Description", exact: true }),
      ).toHaveValue(changed);
      await expect(
        page.getByRole("button", { name: "Save policy" }),
      ).toBeDisabled();
    });
  });

  test("instance policies open read-only with the reason", async ({ page }) => {
    const instance = await createPolicy(null, oneDoseGroup(), {
      name: `${token} instance policy`,
    });

    await page.goto(listPath(facilityId));
    await searchPolicies(page, token);
    await expect(
      policyRow(page, instance.name).getByRole("cell").nth(3),
    ).toHaveText("Instance");
    await page.getByRole("link", { name: instance.name, exact: true }).click();

    await expect(
      titleWithBadge(page, instance.name).getByText("Instance", {
        exact: true,
      }),
    ).toBeVisible();
    const readOnly = page.getByRole("alert").filter({ hasText: "Read only" });
    await expect(readOnly).toContainText(
      "This policy is shared by the instance. Instance policies can be edited in Administration.",
    );
    await expect(page.getByRole("button", { name: "Save policy" })).toHaveCount(
      0,
    );
    await expect(
      page.getByRole("textbox", { name: "Policy name" }),
    ).toBeDisabled();
    await page
      .getByRole("button", { name: "Select Recommendation 1", exact: true })
      .click();
    await expect(
      page.getByRole("group", { name: "Recommendation 1", exact: true }),
    ).toContainText(TEST_VACCINE.display);
    await expect(
      page.getByRole("combobox", { name: "Add vaccine code" }),
    ).toBeDisabled();
    await expect(page.getByRole("button", { name: /^Duplicate / })).toHaveCount(
      0,
    );
  });

  test("the list explains load failures, unverified scopes and empty searches", async ({
    page,
  }) => {
    const policy = await createPolicy(facilityId, oneDoseGroup(), {
      name: `${token} list states`,
    });
    let failList = true;
    let failInstanceCatalogue = true;
    await page.route(
      (url) => url.pathname === POLICY_PATH,
      (route) => {
        const params = new URL(route.request().url()).searchParams;
        const failing = params.has("facility")
          ? failList
          : failInstanceCatalogue;
        return failing
          ? route.fulfill({ status: 503, json: { detail: "Unavailable" } })
          : route.fallback();
      },
    );

    await test.step("A failed list shows the error and Try again", async () => {
      await page.goto(listPath(facilityId));
      const error = page.getByRole("alert").filter({
        hasText: "Unable to load immunization policies. Please try again.",
      });
      await expect(error).toBeVisible();
      await expect(page.getByRole("table")).toHaveCount(0);
      failList = false;
      await error
        .getByRole("button", { name: "Try again", exact: true })
        .click();
      await expect(error).toBeHidden();
    });

    await test.step("Unverified scopes stay unknown until checked again", async () => {
      await searchPolicies(page, token);
      const scope = policyRow(page, policy.name).getByRole("cell").nth(3);
      await expect(scope).toHaveText("Unknown scope");
      const scopeError = page.getByRole("alert").filter({
        hasText:
          "Some policy scopes could not be verified. These policies remain read only.",
      });
      await expect(scopeError).toBeVisible();
      failInstanceCatalogue = false;
      await scopeError
        .getByRole("button", { name: "Try again", exact: true })
        .click();
      await expect(scope).toHaveText("Facility");
      await expect(scopeError).toBeHidden();
    });

    await test.step("A search without matches says so and can be cleared", async () => {
      await searchPolicies(page, `${token} no such policy`);
      await expect(
        page.getByRole("heading", {
          name: "No matching policies",
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        page.getByText("Try a different policy name or clear your search.", {
          exact: true,
        }),
      ).toBeVisible();
      await page
        .getByRole("button", { name: "Clear search", exact: true })
        .click();
      await expect(
        page.getByRole("textbox", { name: "Search policies by name" }),
      ).toHaveValue("");
      await expect(policyRow(page, policy.name)).toBeVisible();
    });
  });
});

test.describe("Facility immunization policies as Nurse", () => {
  test.use({ storageState: "tests/.auth/nurse.json" });

  test("a nurse can list and open policies but cannot create or edit one", async ({
    page,
  }) => {
    const facilityId = getFacilityId();
    const token = `E2E ${faker.string.alphanumeric(10)}`;
    const policy = await createPolicy(facilityId, oneDoseGroup(), {
      name: `${token} nurse view`,
    });

    await test.step("The list has no New policy", async () => {
      await page.goto(listPath(facilityId));
      await searchPolicies(page, token);
      await expect(
        policyRow(page, policy.name).getByRole("cell").nth(3),
      ).toHaveText("Facility");
      await expect(
        page.getByRole("link", { name: "New policy", exact: true }),
      ).toHaveCount(0);
    });

    await test.step("A facility policy opens read-only for lack of permission", async () => {
      await page.getByRole("link", { name: policy.name, exact: true }).click();
      await expect(
        titleWithBadge(page, policy.name).getByText("Facility", {
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        page.getByRole("alert").filter({ hasText: "Read only" }),
      ).toContainText(
        "You can view this policy. Editing requires permission for the facility or instance that owns it.",
      );
      await expect(
        page.getByRole("button", { name: "Save policy" }),
      ).toHaveCount(0);
      await expect(
        page.getByRole("textbox", { name: "Policy name" }),
      ).toBeDisabled();
    });

    await test.step("The new policy page refuses access", async () => {
      await page.goto(`${listPath(facilityId)}/new`);
      await expect(
        page.getByText(
          "You do not have permission to manage immunization policies here.",
          { exact: true },
        ),
      ).toBeVisible();
      await expect(
        page.getByRole("textbox", { name: "Policy name" }),
      ).toHaveCount(0);
    });
  });
});
