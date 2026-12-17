import { expect, test, type Page } from "@playwright/test";
import {
  addTopLevelQuestion,
  adminApiHeaders,
  apiBaseUrl,
  createQuestionnaireAndOpenBuilder,
  pickValuesetFromAutocomplete,
  questionBlock,
} from "tests/helper/questionnaireV2";
import { expectToast } from "tests/helper/ui";
import {
  createFacilityOverride,
  createInstanceValueSet,
  deleteFacilityValueSetsBySlug,
  deleteValueSet,
  resolveSlugForFacility,
  setValueSetStatus,
} from "tests/helper/valueSet";
import { getEncounterId } from "tests/support/encounterId";
import { getFacilityId } from "tests/support/facilityId";
import { getPatientId } from "tests/support/patientId";

test.use({ storageState: "tests/.auth/user.json" });

/** Picks a question type by its cmdk data-value token. */
async function pickType(page: Page, type: string): Promise<void> {
  await page.getByRole("combobox").first().click();
  await page
    .locator(`[data-slot="command-item"][data-value="${type}"]`)
    .click();
}

/**
 * Authors a facility questionnaire with one choice question bound by slug to
 * the instance value set `parentName`, and returns the questionnaire's id.
 */
async function authorSlugBoundQuestion(
  page: Page,
  {
    facilityId,
    title,
    questionTitle,
    parentName,
  }: {
    facilityId: string;
    title: string;
    questionTitle: string;
    parentName: string;
  },
): Promise<string> {
  const detailUrl = await createQuestionnaireAndOpenBuilder(page, {
    basePath: `/facility/${facilityId}/settings/questionnaires`,
    title,
  });
  const questionnaireId =
    detailUrl.match(/questionnaires\/([0-9a-f-]+)/)?.[1] ?? "";
  expect(questionnaireId).not.toBe("");

  await addTopLevelQuestion(page, questionTitle);
  await pickType(page, "choice");
  await page.getByRole("radio", { name: "Value Set" }).click();
  await pickValuesetFromAutocomplete(page, {
    search: parentName,
    optionName: `${parentName} (Instance)`,
  });
  await page.getByRole("button", { name: "Save Changes" }).click();
  await expectToast(page, "Questionnaire updated successfully");
  return questionnaireId;
}

/**
 * A slug-bound choice question resolves its value set per facility: the
 * facility's override of the slug wins over the instance set, and each
 * user can pick either from the search popover. The pick is saved as the
 * user's preference and survives reopening the popover.
 */
test.describe("Fill page: choosing between value-set variants", () => {
  test("the search popover lets the user switch the slug between the facility override and the instance set", async ({
    page,
  }) => {
    const facilityId = getFacilityId();
    const stamp = Date.now();
    // A facility override wins for every fill in the facility, so this spec
    // overrides its own instance set, not one other specs are bound to.
    const parentSlug = `e2e-preference-${stamp}`;
    const parentName = `E2E Preference Units ${stamp}`;
    const overrideName = `E2E Preference Override ${stamp}`;
    const questionTitle = `Dose unit ${stamp}`;
    let questionnaireId = "";

    const parentId = await createInstanceValueSet({
      slug: parentSlug,
      name: parentName,
    });
    const overrideId = await createFacilityOverride({
      facilityId,
      parentId,
      parentSlug,
      name: overrideName,
    });

    try {
      await test.step("Author a choice question bound to the instance set by slug", async () => {
        questionnaireId = await authorSlugBoundQuestion(page, {
          facilityId,
          title: `QV2 VS Preference ${stamp}`,
          questionTitle,
          parentName,
        });
      });

      // Put the real override beyond the first page. Preference writes and
      // terminology resolution still reach the backend.
      const overrideResponse = await fetch(
        `${apiBaseUrl()}/api/v1/valueset/${overrideId}/`,
        {
          headers: adminApiHeaders(),
        },
      );
      expect(overrideResponse.ok).toBe(true);
      const override = await overrideResponse.json();
      await page.route(
        (url) =>
          url.pathname === "/api/v1/valueset/" &&
          url.searchParams.get("facility") === facilityId,
        async (route) => {
          const offset = Number(
            new URL(route.request().url()).searchParams.get("offset") ?? 0,
          );
          const results =
            offset === 0
              ? Array.from({ length: 100 }, (_, index) => ({
                  ...override,
                  id: `unrelated-${index}`,
                  slug: `unrelated-${index}`,
                }))
              : [override];
          await route.fulfill({ json: { count: 101, results } });
        },
      );

      await page.goto(
        `/facility/${facilityId}/patient/${getPatientId()}/encounter/${getEncounterId()}/questionnaire/${questionnaireId}`,
      );
      const block = questionBlock(page, questionTitle);
      await expect(block).toHaveCount(1);

      const openPicker = async () => {
        // Close the picker a previous step left open: clicking the combobox
        // would otherwise toggle it shut instead of reopening it.
        const openDialog = page.getByRole("dialog").last();
        if (await openDialog.isVisible().catch(() => false)) {
          await page.keyboard.press("Escape");
          await expect(openDialog).toBeHidden();
        }
        await block.getByRole("combobox").click();
        const dialog = page.getByRole("dialog").last();
        const scope = (await dialog.isVisible().catch(() => false))
          ? dialog
          : page.locator("[data-radix-popper-content-wrapper]").last();
        await expect(scope.getByText(/^Using /)).toBeVisible();
        return scope;
      };

      const choose = async (
        scope: ReturnType<typeof page.locator>,
        optionName: string,
      ) => {
        await scope.getByRole("button", { name: "Change" }).click();
        await page
          .getByRole("listbox", { name: "Choose which value set to search" })
          .getByRole("option", { name: optionName })
          .click();
        await expect(scope.getByText(`Using ${optionName}`)).toBeVisible();
      };

      await test.step("Pick the facility override; the popover and the backend both switch", async () => {
        const scope = await openPicker();
        await choose(scope, overrideName);
        expect(
          (await resolveSlugForFacility(parentSlug, facilityId)).name,
        ).toBe(overrideName);
      });

      await test.step("Pick the instance set; the preference persists across reopen", async () => {
        const scope = await openPicker();
        await choose(scope, parentName);
        // Asserted server-side: reopening alone would only prove the
        // client's cache changed, and the toast from the previous pick can
        // still be on screen.
        expect(
          (await resolveSlugForFacility(parentSlug, facilityId)).name,
        ).toBe(parentName);

        const reopened = await openPicker();
        await expect(reopened.getByText(`Using ${parentName}`)).toBeVisible();
      });
    } finally {
      await deleteFacilityValueSetsBySlug(facilityId, parentSlug);
      await deleteValueSet(parentId);
    }
  });

  test("only an Active facility customization replaces the shared set; a retired one falls back to it", async ({
    page,
  }) => {
    const facilityId = getFacilityId();
    const stamp = Date.now();
    const parentSlug = `e2e-customization-${stamp}`;
    const parentName = `E2E Customization Units ${stamp}`;
    const overrideName = `E2E Customization Override ${stamp}`;
    const questionTitle = `Customized unit ${stamp}`;

    // The shared set offers milligram; the customization adds kilogram.
    const parentId = await createInstanceValueSet({
      slug: parentSlug,
      name: parentName,
    });
    const overrideId = await createFacilityOverride({
      facilityId,
      parentId,
      parentSlug,
      name: overrideName,
      include: {
        system: "http://unitsofmeasure.org",
        version: null,
        concept: [{ code: "kg", display: "kilogram" }],
      },
    });
    await setValueSetStatus(overrideId, "draft");

    try {
      const questionnaireId = await authorSlugBoundQuestion(page, {
        facilityId,
        title: `QV2 VS Customization ${stamp}`,
        questionTitle,
        parentName,
      });
      const fillUrl = `/facility/${facilityId}/patient/${getPatientId()}/encounter/${getEncounterId()}/questionnaire/${questionnaireId}`;

      /** Opens the question's code search (after a fresh load of the form). */
      const openCodeSearch = async () => {
        await page.goto(fillUrl);
        const block = questionBlock(page, questionTitle);
        await expect(block).toHaveCount(1);
        await block.getByRole("combobox").click();
        const dialog = page.getByRole("dialog").last();
        const scope = (await dialog.isVisible().catch(() => false))
          ? dialog
          : page.locator("[data-radix-popper-content-wrapper]").last();
        await expect(
          scope.getByRole("option", { name: /milligram/ }),
        ).toBeVisible();
        return scope;
      };

      await test.step("A Draft customization is not used: the shared set is searched", async () => {
        const scope = await openCodeSearch();
        await expect(
          scope.getByRole("option", { name: /kilogram/ }),
        ).toHaveCount(0);
        await expect(scope.getByRole("button", { name: "Change" })).toHaveCount(
          0,
        );
        expect(
          (await resolveSlugForFacility(parentSlug, facilityId)).name,
        ).toBe(parentName);
      });

      await test.step("Once Active, the customization replaces the shared set", async () => {
        await setValueSetStatus(overrideId, "active");
        const scope = await openCodeSearch();
        await expect(scope.getByText(`Using ${overrideName}`)).toBeVisible();
        await expect(
          scope.getByRole("button", { name: "Change" }),
        ).toBeVisible();
        await expect(
          scope.getByRole("option", { name: /kilogram/ }),
        ).toBeVisible();
        expect(
          (await resolveSlugForFacility(parentSlug, facilityId)).name,
        ).toBe(overrideName);
      });

      await test.step("Retired, it is dropped and the shared set is searched again", async () => {
        await setValueSetStatus(overrideId, "retired");
        const scope = await openCodeSearch();
        await expect(
          scope.getByRole("option", { name: /kilogram/ }),
        ).toHaveCount(0);
        await expect(scope.getByRole("button", { name: "Change" })).toHaveCount(
          0,
        );
        expect(
          (await resolveSlugForFacility(parentSlug, facilityId)).name,
        ).toBe(parentName);
      });
    } finally {
      await deleteFacilityValueSetsBySlug(facilityId, parentSlug);
      await deleteValueSet(parentId);
    }
  });
});
