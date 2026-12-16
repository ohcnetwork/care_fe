import { faker } from "@faker-js/faker";
import { expect, test, type Page } from "@playwright/test";
import { createFacility } from "tests/helper/facilitySeed";
import { expectToast } from "tests/helper/ui";
import { expectedSlug } from "tests/helper/utils";
import {
  createFacilityValueSet,
  deleteFacilityValueSetsBySlug,
  listFacilityValueSets,
} from "tests/helper/valueSet";
import { getFacilityId } from "tests/support/facilityId";

import {
  recordValueSetWrites,
  saveButton,
  saveStatus,
  uniqueValueSet,
} from "./valuesetFacilityUi";

test.use({ storageState: "tests/.auth/user.json" });

/**
 * Each starting-point radio takes its accessible name from its whole option
 * card (title + hint), so match the option title at the start of the name.
 */
function usageModeRadio(
  page: Page,
  title: "Separate value set" | "Facility customization",
) {
  return page.getByRole("radio", { name: new RegExp(`^${title}`) });
}

test.describe("Facility value sets", () => {
  let facilityId: string;
  let basePath: string;

  test.beforeEach(async ({ page }) => {
    facilityId = getFacilityId();
    basePath = `/facility/${facilityId}/settings/valuesets`;
    await page.goto(basePath);
  });

  test("create a facility value set and land on its edit page with departments", async ({
    page,
  }) => {
    const name = `Facility VS ${faker.word.words(2)} ${Date.now()}`;
    const description = faker.lorem.sentence();

    await test.step("List shows both sources and a create action", async () => {
      await expect(
        page.getByRole("heading", { name: "ValueSets", level: 1 }),
      ).toBeVisible();
      await expect(
        page.getByRole("tab", { name: "This facility" }),
      ).toBeVisible();
      await expect(
        page.getByRole("tab", { name: "Shared catalogue" }),
      ).toBeVisible();
      await page.getByRole("link", { name: "Create ValueSet" }).click();
      await page.waitForURL(/\/settings\/valuesets\/create$/);
    });

    await test.step("Fill the form; a separate value set is selected by default", async () => {
      await page.getByRole("textbox", { name: "Name *" }).fill(name);
      await page
        .getByRole("textbox", { name: "Description" })
        .fill(description);
      await expect(
        page.getByRole("heading", { name: "Starting point", exact: true }),
      ).toBeVisible();
      await expect(usageModeRadio(page, "Separate value set")).toBeChecked();
      await expect(
        usageModeRadio(page, "Facility customization"),
      ).toBeDisabled();

      await page.getByRole("button", { name: "Add Rule" }).first().click();
      await page.getByRole("combobox", { name: "System" }).click();
      await page.getByRole("option", { name: "SNOMED" }).click();
      await page.getByRole("button", { name: "Add Concept" }).click();
      await page.getByRole("textbox", { name: "Code" }).fill("386661006");
      await page.getByLabel("Verify code").click();
      await expect(
        page
          .getByRole("listitem")
          .filter({ hasText: "Code verified successfully" }),
      ).toBeVisible();
    });

    await test.step("Save lands on the edit page, where departments are set", async () => {
      const [createRequest] = await Promise.all([
        page.waitForRequest(
          (request) =>
            request.method() === "POST" &&
            new URL(request.url()).pathname === "/api/v1/valueset/",
        ),
        page.getByRole("button", { name: "Save ValueSet" }).click(),
      ]);
      expect(createRequest.postDataJSON()).toMatchObject({
        disable_composition: false,
        inherited: false,
      });
      await expectToast(page, /valueset created successfully/i);
      await page.waitForURL(/\/settings\/valuesets\/[0-9a-f-]+\/edit$/);
      await expect(page.getByText("Departments with access")).toBeVisible();
      await expect(page.getByRole("textbox", { name: "Name *" })).toHaveValue(
        name,
      );
      await expect(
        page.getByRole("textbox", { name: "Slug *" }),
      ).toBeDisabled();
    });

    await test.step("It is listed under This facility", async () => {
      await page.goto(basePath);
      await page.getByRole("textbox", { name: "Search ValueSets" }).fill(name);
      const row = page.getByRole("row").filter({
        has: page.getByText(name, { exact: true }),
      });
      await expect(row).toHaveCount(1);
      await expect(row.getByText(name, { exact: true })).toBeVisible();
      await expect(row.getByText(description, { exact: true })).toBeVisible();
    });
  });

  test("customize an instance value set into a facility override", async ({
    page,
    request,
  }) => {
    const parentSlug = "system-nutrients";
    const parentName = "Nutrients";
    const name = `${parentName} for facility ${Date.now()}`;
    // A facility of its own: the override replaces Nutrients in every picker
    // of its facility, and its slug is unique per facility, so another copy
    // of this test would delete it or fail to create its own.
    const { id: facilityId } = await createFacility(request);
    const basePath = `/facility/${facilityId}/settings/valuesets`;
    await page.goto(basePath);

    try {
      await test.step("Shared catalogue offers Preview and Customize per row", async () => {
        await page.getByRole("tab", { name: "Shared catalogue" }).click();
        await page
          .getByRole("textbox", { name: "Search ValueSets" })
          .fill(parentName);
        const row = page.getByRole("row").filter({
          has: page.getByText(parentName, { exact: true }),
        });
        await expect(row).toHaveCount(1);
        await expect(
          row.getByRole("button", { name: "Preview" }),
        ).toBeVisible();
        await row.getByRole("link", { name: "Customize" }).click();
        await page.waitForURL(
          /\/settings\/valuesets\/create\?parent=[0-9a-f-]+$/,
        );
      });

      await test.step("The create form is seeded as an override of the parent", async () => {
        await expect(
          usageModeRadio(page, "Facility customization"),
        ).toBeChecked();
        const slug = page.getByRole("textbox", { name: "Slug *" });
        await expect(slug).toBeDisabled();
        await expect(slug).toHaveValue(parentSlug);
        await expect(
          page.getByRole("combobox").filter({ hasText: parentName }),
        ).toBeVisible();
      });

      await test.step("Switching modes preserves a manually authored separate slug", async () => {
        const useParentRules = page.getByRole("switch", {
          name: "Use parent rules",
          exact: true,
        });
        await expect(useParentRules).toBeChecked();
        await useParentRules.click();
        await expect(useParentRules).not.toBeChecked();
        const slug = page.getByRole("textbox", { name: "Slug *" });
        const separate = usageModeRadio(page, "Separate value set");
        const customization = usageModeRadio(page, "Facility customization");
        const separateSlug = `local-${Date.now()}`;

        await separate.click();
        await expect(separate).toBeChecked();
        await expect(useParentRules).not.toBeChecked();
        await expect(slug).toBeEnabled();
        await page.getByRole("textbox", { name: "Name *" }).fill(name);
        await expect(slug).toHaveValue(expectedSlug(name));
        await slug.fill(separateSlug);

        await customization.click();
        await expect(customization).toBeChecked();
        await expect(useParentRules).not.toBeChecked();
        await expect(slug).toBeDisabled();
        await expect(slug).toHaveValue(parentSlug);

        await separate.click();
        await expect(slug).toBeEnabled();
        await expect(slug).toHaveValue(separateSlug);

        await customization.click();
        await expect(slug).toBeDisabled();
        await expect(slug).toHaveValue(parentSlug);
      });

      await test.step("Naming it does not touch the inherited slug; save", async () => {
        await page.getByRole("textbox", { name: "Name *" }).fill(name);
        await expect(page.getByRole("textbox", { name: "Slug *" })).toHaveValue(
          parentSlug,
        );
        const [createRequest] = await Promise.all([
          page.waitForRequest(
            (request) =>
              request.method() === "POST" &&
              new URL(request.url()).pathname === "/api/v1/valueset/",
          ),
          page.getByRole("button", { name: "Save ValueSet" }).click(),
        ]);
        expect(createRequest.postDataJSON()).toMatchObject({
          disable_composition: true,
          inherited: true,
          slug: parentSlug,
        });
        await expectToast(page, /valueset created successfully/i);
        await page.waitForURL(/\/settings\/valuesets\/[0-9a-f-]+\/edit$/);
        await expect(
          page.getByRole("textbox", { name: "Slug *" }),
        ).toBeDisabled();
        await expect(page.getByRole("textbox", { name: "Slug *" })).toHaveValue(
          parentSlug,
        );
        await expect(
          page.getByRole("switch", { name: "Use parent rules", exact: true }),
        ).not.toBeChecked();
      });

      await test.step("The override is listed for this facility under the parent's slug", async () => {
        await page.goto(basePath);
        await page
          .getByRole("textbox", { name: "Search ValueSets" })
          .fill(name);
        const row = page.getByRole("row").filter({
          has: page.getByText(name, { exact: true }),
        });
        await expect(row).toHaveCount(1);
        await expect(
          row.getByText(`Slug: ${parentSlug}`, { exact: true }),
        ).toBeVisible();
      });
    } finally {
      await deleteFacilityValueSetsBySlug(facilityId, parentSlug);
    }
  });
});

test.describe("Facility value set create form", () => {
  let facilityId: string;
  let createPath: string;

  test.beforeEach(() => {
    facilityId = getFacilityId();
    createPath = `/facility/${facilityId}/settings/valuesets/create`;
  });

  test("the parent picker labels where each set lives and turns on Use parent rules; a system- slug is refused", async ({
    page,
  }) => {
    const parent = uniqueValueSet("E2E Parent VS");
    await createFacilityValueSet({ facilityId, ...parent });
    const { name } = uniqueValueSet("E2E Child VS");
    const systemSlug = `system-${parent.slug}`;

    await page.goto(createPath);
    const parentPicker = page.getByRole("combobox", {
      name: /^Parent value set/,
    });
    const search = page.getByRole("combobox", {
      name: "Search option...",
      exact: true,
    });

    await test.step("Options say whether a set is this facility's or the instance's", async () => {
      await parentPicker.click();
      await search.fill("Nutrients");
      await expect(
        page.getByRole("option", { name: "Nutrients (Instance)" }),
      ).toBeVisible();
      await search.fill(parent.name);
      await page
        .getByRole("option", { name: `${parent.name} (This facility)` })
        .click();
      await expect(parentPicker).toContainText(parent.name);
    });

    await test.step("A parent turns on Use parent rules; a facility parent cannot be customized", async () => {
      await expect(
        page.getByRole("switch", { name: "Use parent rules", exact: true }),
      ).toBeChecked();
      await expect(usageModeRadio(page, "Separate value set")).toBeChecked();
      await expect(
        usageModeRadio(page, "Facility customization"),
      ).toBeDisabled();
    });

    await test.step("A slug containing system- is refused on save", async () => {
      await page.getByRole("textbox", { name: "Name *" }).fill(name);
      await page.getByRole("textbox", { name: "Slug *" }).fill(systemSlug);
      const created = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === "/api/v1/valueset/" &&
          response.request().method() === "POST",
      );
      await saveButton(page).click();
      const response = await created;
      expect(response.status()).toBe(400);
      expect(response.request().postDataJSON()).toMatchObject({
        parent: expect.any(String),
        slug: systemSlug,
      });
      await expectToast(
        page,
        "Value error, Cannot create valueset with system like slug",
      );
      await expect(page).toHaveURL(createPath);
      expect(
        (await listFacilityValueSets(facilityId)).filter(
          (valueset) => valueset.slug === systemSlug,
        ),
      ).toHaveLength(0);
    });
  });

  test("Save stays off until a change, and leaving with unsaved changes asks first", async ({
    page,
  }) => {
    const writes = recordValueSetWrites(page);

    await test.step("Save stays off until a change", async () => {
      await page.goto(`/facility/${facilityId}/settings/valuesets`);
      await page.getByRole("link", { name: "Create ValueSet" }).click();
      await expect(page).toHaveURL(createPath);
      await expect(saveStatus(page)).toHaveText("No changes to save");
      await expect(saveButton(page)).toBeDisabled();

      await page
        .getByRole("textbox", { name: "Name *" })
        .fill(uniqueValueSet().name);
      await expect(saveStatus(page)).toHaveText("Unsaved changes");
      await expect(saveButton(page)).toBeEnabled();
    });

    // The prompt is the browser's confirm dialog: dismiss it first to stay,
    // then accept it to leave.
    const prompts: string[] = [];
    page.on("dialog", (dialog) => {
      prompts.push(dialog.message());
      void (prompts.length === 1 ? dialog.dismiss() : dialog.accept());
    });
    const back = page.getByRole("button", { name: "Back to ValueSets" });

    await test.step("Dismissing the prompt stays on the form", async () => {
      await back.click();
      await expect
        .poll(() => prompts)
        .toEqual(["You have unsaved changes. Leave without saving?"]);
      await expect(page).toHaveURL(createPath);
    });

    await test.step("Accepting the prompt leaves without saving", async () => {
      await back.click();
      await expect.poll(() => prompts.length).toBe(2);
      await expect(page).toHaveURL(
        new RegExp(`/facility/${facilityId}/settings/valuesets(\\?|$)`),
      );
      await expect(
        page.getByRole("heading", { name: "ValueSets", level: 1 }),
      ).toBeVisible();
      expect(writes).toHaveLength(0);
    });
  });

  test("a slug another value set of this facility uses is refused with a clear message", async ({
    page,
  }) => {
    test.fixme(
      true,
      'Expected a slug error and no new set; the backend answers 500 (IntegrityError on unique_valueset_slug_facility: ValueSetCreateSpec has no uniqueness check, care emr/resources/valueset/spec.py:66) and the editor shows "Something went wrong..!" (src/Utils/request/errorHandler.ts:66)',
    );
    const existing = uniqueValueSet("E2E Taken Slug");
    await createFacilityValueSet({ facilityId, ...existing });
    const { name } = uniqueValueSet("E2E Duplicate Slug");

    await page.goto(createPath);
    await page.getByRole("textbox", { name: "Name *" }).fill(name);
    await page.getByRole("textbox", { name: "Slug *" }).fill(existing.slug);
    const created = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/v1/valueset/" &&
        response.request().method() === "POST",
    );
    await saveButton(page).click();
    expect((await created).status()).toBe(400);
    await expectToast(page, /slug/i);
    await expect(page.getByText("Something went wrong..!")).toHaveCount(0);
    await expect(page).toHaveURL(createPath);
    expect(
      (await listFacilityValueSets(facilityId)).filter(
        (valueset) => valueset.slug === existing.slug,
      ),
    ).toHaveLength(1);
  });
});

const RETIRED_SHARED_VALUE_SET = {
  id: "fb6dc55c-f5d0-47ae-b180-1d06a32dcbbf",
  slug: "retired-shared-options",
  name: "Retired shared options",
  description: "A retired identifier still participates in slug resolution.",
  status: "retired",
  is_system_defined: false,
  disable_composition: false,
  compose: { include: [], exclude: [] },
  created_by: null,
  updated_by: null,
};

/** Mock reads and abort every value-set mutation, even if a guard regresses. */
async function mockSharedCatalogue(
  page: Page,
  shouldFail: () => boolean = () => false,
) {
  const mutations: string[] = [];
  const catalogueQueries: URL[] = [];

  await page.route(
    (url) => url.pathname.startsWith("/api/v1/valueset/"),
    async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (request.method() !== "GET") {
        mutations.push(`${request.method()} ${url.pathname}`);
        await route.abort();
        return;
      }
      if (url.pathname !== "/api/v1/valueset/") {
        await route.fallback();
        return;
      }

      const isShared = url.searchParams.get("auth_context") === "instance";
      const isCatalogue = isShared && !url.searchParams.has("status");
      if (isCatalogue) {
        catalogueQueries.push(url);
        if (shouldFail()) {
          await route.fulfill({
            status: 503,
            json: { detail: "Shared catalogue unavailable" },
          });
          return;
        }
      }

      // The active parent picker cannot see this retired set. Only the
      // all-status identifier check can discover the collision.
      const results = isCatalogue ? [RETIRED_SHARED_VALUE_SET] : [];
      await route.fulfill({ json: { count: results.length, results } });
    },
  );

  return { mutations, catalogueQueries };
}

test.describe("Facility value-set slug safeguards (mocked, no writes)", () => {
  test("a separate value set cannot use a retired shared identifier", async ({
    page,
  }) => {
    const { mutations, catalogueQueries } = await mockSharedCatalogue(page);
    await page.goto(`/facility/${getFacilityId()}/settings/valuesets/create`);

    await expect(usageModeRadio(page, "Separate value set")).toBeChecked();
    await expect(usageModeRadio(page, "Facility customization")).toBeDisabled();
    await page.getByRole("textbox", { name: "Name *" }).fill("Local options");
    const slug = page.getByRole("textbox", { name: "Slug *" });
    await slug.fill(RETIRED_SHARED_VALUE_SET.slug);
    const conflict =
      "This slug belongs to a shared value set. Choose a different slug, or select that value set as the parent and use Facility customization.";
    await expect(slug).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByText(conflict, { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Save ValueSet" }).click();
    await expect(
      page.getByText("Review these fields before saving", { exact: true }),
    ).toBeVisible();
    await expect(page).toHaveURL(/\/settings\/valuesets\/create$/);
    expect(catalogueQueries.length).toBeGreaterThan(0);
    expect(mutations).toHaveLength(0);
  });

  test("a failed shared catalogue check blocks saving until retry succeeds", async ({
    page,
  }) => {
    let failCatalogue = true;
    const { mutations, catalogueQueries } = await mockSharedCatalogue(
      page,
      () => failCatalogue,
    );
    await page.goto(`/facility/${getFacilityId()}/settings/valuesets/create`);
    await page.getByRole("textbox", { name: "Name *" }).fill("Local options");
    const save = page.getByRole("button", { name: "Save ValueSet" });
    const failure = page.getByRole("alert").filter({
      hasText:
        "Could not check this slug. Retry before saving a separate value set.",
    });
    await expect(failure).toBeVisible();
    await expect(save).toBeDisabled();

    failCatalogue = false;
    await page.getByRole("button", { name: "Try Again", exact: true }).click();
    await expect(failure).toBeHidden();
    await expect(save).toBeEnabled();
    await expect(page.getByRole("textbox", { name: "Slug *" })).toHaveValue(
      "local-options",
    );
    expect(catalogueQueries.length).toBeGreaterThanOrEqual(2);
    expect(mutations).toHaveLength(0);
  });
});
