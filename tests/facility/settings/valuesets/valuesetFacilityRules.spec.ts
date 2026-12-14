import { expect, test } from "@playwright/test";
import { expectToast } from "tests/helper/ui";
import { listFacilityValueSets } from "tests/helper/valueSet";
import { getFacilityId } from "tests/support/facilityId";

import {
  addRule,
  mockCodeLookup,
  recordValueSetWrites,
  saveButton,
  uniqueValueSet,
  valuesetsPath,
} from "./valuesetFacilityUi";

test.use({ storageState: "tests/.auth/user.json" });

/** A code the mocked terminology service does not know. */
const UNKNOWN_CODE = "999999999";

/**
 * Include and exclude rules on the facility value set editor. Code
 * verification (`lookup_code`) is answered by a mock, so these tests do not
 * depend on the terminology server.
 */
test.describe("Build include and exclude rules for a facility value set", () => {
  let facilityId: string;

  test.beforeEach(async ({ page }) => {
    facilityId = getFacilityId();
    await mockCodeLookup(page, UNKNOWN_CODE);
    await page.goto(`${valuesetsPath(facilityId)}/create`);
    await expect(
      page.getByRole("heading", { name: "Create ValueSet" }),
    ).toBeVisible();
  });

  test("an unknown or unverified code blocks saving and points to its rule", async ({
    page,
  }) => {
    const writes = recordValueSetWrites(page);
    const { name } = uniqueValueSet("E2E Rules VS");
    await page.getByRole("textbox", { name: "Name *" }).fill(name);
    const { card } = await addRule(page, "include", "SNOMED");
    await card.getByRole("button", { name: "Add Concept" }).click();
    const code = card.getByRole("textbox", { name: "Code", exact: true });
    const display = card.getByRole("textbox", { name: "Display name" });

    await test.step("A code the terminology service does not know fails to verify", async () => {
      await code.fill(UNKNOWN_CODE);
      await card.getByRole("button", { name: "Verify code" }).click();
      await expect(card.getByRole("alert")).toHaveText(
        "We couldn't verify this code. Check the code and terminology system, then try again.",
      );
      await expect(code).toHaveAttribute("aria-invalid", "true");
      await expect(
        card.getByRole("button", { name: "Verify code" }),
      ).toHaveText("Try Again");
      await expect(display).toHaveValue("");
      await expect(display).toHaveAttribute("placeholder", "Unverified");
    });

    await test.step("Saving lists the issue and marks the rule", async () => {
      await saveButton(page).click();
      await expect(
        page.getByText("Review these fields before saving", { exact: true }),
      ).toBeVisible();
      await expect(
        card.getByRole("button", { name: "Include rule 1", exact: true }),
      ).toContainText("Needs attention");
      await expect(
        card.getByText("Verify this code before saving."),
      ).toBeVisible();
      await expect(page).toHaveURL(`${valuesetsPath(facilityId)}/create`);
    });

    await test.step("A known code verifies and clears the issue", async () => {
      await code.fill("22298006");
      await card.getByRole("button", { name: "Verify code" }).click();
      await expectToast(page, "Code verified successfully");
      await expect(display).toHaveValue("Mock concept 22298006");
      await expect(
        card.getByRole("button", { name: "Code Verified" }),
      ).toBeDisabled();
      await expect(
        card.getByRole("button", { name: "Include rule 1", exact: true }),
      ).not.toContainText("Needs attention");
      await expect(card.getByRole("alert")).toHaveCount(0);
    });

    await test.step("Changing the system clears the verified name", async () => {
      await card.getByRole("combobox", { name: "System" }).click();
      await page.getByRole("option", { name: "LOINC", exact: true }).click();
      await expect(display).toHaveValue("");
      await expect(code).toHaveValue("22298006");
      await expect(
        card.getByRole("button", { name: "Verify code" }),
      ).toBeEnabled();
    });

    await test.step("Changing the code clears the verified name too", async () => {
      await card.getByRole("button", { name: "Verify code" }).click();
      await expect(display).toHaveValue("Mock concept 22298006");
      await code.fill("22298007");
      await expect(display).toHaveValue("");
    });

    expect(writes).toHaveLength(0);
  });

  test("removing a rule can be undone", async ({ page }) => {
    const includeCount = page
      .getByRole("heading", { name: "Include rules", exact: true })
      .locator("..");

    await test.step("Add two include rules", async () => {
      await addRule(page, "include", "SNOMED");
      const { card } = await addRule(page, "include", "UCUM");
      await card.getByRole("button", { name: "Add Concept" }).click();
      await card.getByRole("textbox", { name: "Code", exact: true }).fill("mg");
      await expect(includeCount).toHaveText("Include rules2");
    });

    await test.step("Remove the second rule", async () => {
      await page.getByRole("button", { name: "Remove Include rule 2" }).click();
      await expect(
        page.getByRole("status").filter({ hasText: "Rule removed" }),
      ).toBeVisible();
      await expect(includeCount).toHaveText("Include rules1");
      await expect(
        page.getByRole("button", { name: "Include rule 2", exact: true }),
      ).toHaveCount(0);
    });

    await test.step("Undo restores it with its system and code", async () => {
      await page.getByRole("button", { name: "Undo" }).click();
      await expect(includeCount).toHaveText("Include rules2");
      await expect(page.getByText("Rule removed")).toHaveCount(0);
      const restored = page.locator('[data-slot="collapsible"]').filter({
        has: page.getByRole("button", { name: "Include rule 2", exact: true }),
      });
      await expect(
        restored.getByRole("combobox", { name: "System" }),
      ).toHaveText("UCUM");
      await expect(
        restored.getByRole("textbox", { name: "Code", exact: true }),
      ).toHaveValue("mg");
    });
  });

  test("an empty rule warns that it takes every code; an unsupported filter operator is refused", async ({
    page,
  }) => {
    const { name } = uniqueValueSet("E2E Filter VS");

    const card =
      await test.step("An empty rule warns that it takes every code", async () => {
        await page.getByRole("textbox", { name: "Name *" }).fill(name);
        const rule = (await addRule(page, "include", "SNOMED")).card;
        await expect(
          rule.getByText(
            "This rule includes every code in SNOMED. Add concepts or filters to narrow it down.",
          ),
        ).toBeVisible();
        await expect(rule).toContainText("SNOMED · 0 concepts · 0 filters");
        return rule;
      });

    await test.step("A filter replaces the warning", async () => {
      await card.getByText("Advanced: filter by properties").click();
      await card.getByRole("button", { name: "Add Filter" }).click();
      await card.getByRole("textbox", { name: "Property" }).fill("concept");
      await card.getByRole("textbox", { name: "Operator" }).fill("bogus-op");
      await card
        .getByRole("textbox", { name: "Value", exact: true })
        .fill("404684003");
      await expect(
        card.getByText(/^This rule includes every code/),
      ).toHaveCount(0);
      await expect(card).toContainText("SNOMED · 0 concepts · 1 filter");
    });

    await test.step("Save is refused for the unsupported operator", async () => {
      const created = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === "/api/v1/valueset/" &&
          response.request().method() === "POST",
      );
      await saveButton(page).click();
      expect((await created).status()).toBe(400);
      await expectToast(page, /^Value error, Invalid op value bogus-op\./);
      await expect(page).toHaveURL(`${valuesetsPath(facilityId)}/create`);
      expect(
        (await listFacilityValueSets(facilityId)).filter(
          (valueset) => valueset.name === name,
        ),
      ).toHaveLength(0);
    });
  });
});
