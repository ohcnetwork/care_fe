import { faker } from "@faker-js/faker";
import { type Dialog, expect, type Page, test } from "@playwright/test";
import {
  departmentCards,
  departmentTrigger,
  selectDepartment,
} from "tests/helper/departmentSelect";
import { createDepartment } from "tests/helper/facilitySeed";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import {
  createFacilityQuestionnaireViaApi,
  loadQuestionnaireListPage,
  questionnaireHeaderBadges,
  stringQuestion,
} from "tests/helper/questionnaireV2";
import {
  apiRequest,
  createRoleUser,
  newSignedInPage,
} from "tests/helper/roleUser";
import { withSearch } from "tests/helper/searchParams";
import { expectAndDismissToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

/**
 * Department sharing of facility questionnaires (docs: "Share a
 * questionnaire with departments"). Every other facility questionnaire spec
 * runs as the superuser, who sees every questionnaire; these use the root
 * organization's nurse and disposable users who hold a role in one
 * department only.
 *
 * On this backend a new facility questionnaire is shared with the root
 * organization ("Administration") as soon as it is created
 * (`perform_create` → `sync_facility_org_cache`), so root members see it
 * before any department is saved, as the create, clone and import pages
 * say.
 */

test.use({ storageState: "tests/.auth/user.json" });

const UNSAVED_PROMPT = "You have unsaved changes. Leave without saving?";

function listPath(facilityId: string) {
  return `/facility/${facilityId}/settings/questionnaires`;
}

/** An active facility encounter questionnaire with one question. */
async function seedQuestionnaire(title: string) {
  return createFacilityQuestionnaireViaApi({
    facilityId: getFacilityId(),
    title,
    slug: `e2e-dept-${faker.string.alphanumeric(10).toLowerCase()}`,
    questions: [stringQuestion("Department note")],
  });
}

/** Searches the facility list (Active tab) and returns the titles it shows. */
async function listedTitles(page: Page, search: string): Promise<string[]> {
  const { titles } = await loadQuestionnaireListPage(
    page,
    () => page.goto(withSearch(listPath(getFacilityId()), { search })),
    { title: search, status: "active" },
  );
  if (titles.length === 0) {
    await expect(page.getByText("No questionnaires found")).toBeVisible();
  }
  return titles;
}

/** Whether the encounter's Forms picker offers the questionnaire `title`. */
async function expectFormOffered(
  page: Page,
  encounterUrl: string,
  title: string,
  offered: boolean,
) {
  await page.goto(encounterUrl);
  await page.getByRole("button", { name: "Forms" }).click();
  // Wait for the search itself: before it lands, the picker can already
  // show "No results" for the unfiltered list.
  const searched = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return (
      url.pathname === "/api/v1/questionnaire/" &&
      url.searchParams.get("title") === title
    );
  });
  await page.locator("[cmdk-input]").fill(title);
  await searched;
  if (offered) {
    await expect(page.getByRole("option", { name: title })).toBeVisible();
  } else {
    await expect(page.getByText(/no results/i)).toBeVisible();
  }
}

function saveButton(page: Page) {
  return page.getByRole("button", { name: "Save Questionnaire" });
}

test.describe("Facility questionnaire department sharing", () => {
  test("sharing with a department lets its members list and fill it; removing the department takes that away", async ({
    page,
    browser,
    request,
  }) => {
    test.slow();
    const facilityId = getFacilityId();
    const stamp = faker.string.alphanumeric(8);
    const title = `QV2 Department Share ${stamp}`;
    const department = await createDepartment(request, facilityId, {
      name: `QV2 Dept ${stamp}`,
    });
    const member = await createRoleUser({
      role: "Nurse",
      facilityOrganizationId: department.id,
    });
    // The department member can open this encounter: it belongs to the
    // department.
    const { patientId, encounterId } = await createQuestionnaireEncounter(
      facilityId,
      { organizations: [department.id] },
    );
    const encounterUrl = `/facility/${facilityId}/patient/${patientId}/encounter/${encounterId}/updates`;
    const questionnaire = await seedQuestionnaire(title);
    const detailUrl = `${listPath(facilityId)}/${questionnaire.id}`;

    const { context: memberContext, page: memberPage } = await newSignedInPage(
      browser,
      member,
    );
    const rootContext = await browser.newContext({
      storageState: "tests/.auth/nurse.json",
    });
    const rootPage = await rootContext.newPage();

    try {
      await test.step("Before sharing, root members see it and the department member does not", async () => {
        expect(await listedTitles(rootPage, title)).toEqual([title]);
        expect(await listedTitles(memberPage, title)).toEqual([]);
        await expectFormOffered(memberPage, encounterUrl, title, false);
      });

      await test.step("Share it with the department on the questionnaire page", async () => {
        await page.goto(detailUrl);
        await expect(questionnaireHeaderBadges(page, title)).toHaveText([
          "Facility",
          "Active",
          "v1",
        ]);
        await expect(saveButton(page)).toBeDisabled();
        await selectDepartment(page, page, department.name, {
          multiple: true,
        });
        await expect(
          departmentCards(page).filter({ hasText: department.name }),
        ).toBeVisible();
        await expect(saveButton(page)).toBeEnabled();
        await saveButton(page).click();
        await expectAndDismissToast(page, "Questionnaire updated successfully");
      });

      await test.step("The department is saved and the version stays v1", async () => {
        await page.goto(detailUrl);
        await expect(
          departmentCards(page).filter({ hasText: department.name }),
        ).toBeVisible();
        await expect(questionnaireHeaderBadges(page, title)).toHaveText([
          "Facility",
          "Active",
          "v1",
        ]);
        await expect(saveButton(page)).toBeDisabled();
      });

      await test.step("The department member now lists it and is offered it in encounter Forms", async () => {
        expect(await listedTitles(memberPage, title)).toEqual([title]);
        await expectFormOffered(memberPage, encounterUrl, title, true);
      });

      await test.step("Remove the department and save", async () => {
        await departmentCards(page)
          .filter({ hasText: department.name })
          .getByRole("button", {
            name: `Remove ${department.name}`,
            exact: true,
          })
          .click();
        await expect(
          departmentCards(page).filter({ hasText: department.name }),
        ).toBeHidden();
        await saveButton(page).click();
        await expectAndDismissToast(page, "Questionnaire updated successfully");
        await page.goto(detailUrl);
        await expect(departmentCards(page)).toHaveCount(0);
        await expect(departmentTrigger(page)).toBeVisible();
        await expect(questionnaireHeaderBadges(page, title)).toHaveText([
          "Facility",
          "Active",
          "v1",
        ]);
      });

      await test.step("The department member loses it; root members keep it", async () => {
        expect(await listedTitles(memberPage, title)).toEqual([]);
        await expectFormOffered(memberPage, encounterUrl, title, false);
        expect(await listedTitles(rootPage, title)).toEqual([title]);
      });
    } finally {
      await memberContext.close();
      await rootContext.close();
    }
  });

  test("members of the department above a shared department see it; members of a sub-department do not see one shared with its parent", async ({
    browser,
    request,
  }) => {
    const facilityId = getFacilityId();
    const stamp = faker.string.alphanumeric(8);
    const prefix = `QV2 Dept Tree ${stamp}`;
    const parent = await createDepartment(request, facilityId, {
      name: `QV2 Parent ${stamp}`,
    });
    const child = await createDepartment(request, facilityId, {
      name: `QV2 Child ${stamp}`,
      parent: parent.id,
    });
    const sharedWithChild = await seedQuestionnaire(`${prefix} child form`);
    const sharedWithParent = await seedQuestionnaire(`${prefix} parent form`);
    await apiRequest(
      `/api/v1/questionnaire/${sharedWithChild.id}/set_facility_organizations/`,
      { body: { facility_organizations: [child.id] } },
    );
    await apiRequest(
      `/api/v1/questionnaire/${sharedWithParent.id}/set_facility_organizations/`,
      { body: { facility_organizations: [parent.id] } },
    );
    const [parentMember, childMember] = await Promise.all(
      [parent, child].map((department) =>
        createRoleUser({
          role: "Nurse",
          facilityOrganizationId: department.id,
        }),
      ),
    );

    for (const [label, user, expected] of [
      [
        "A parent-department member sees both",
        parentMember,
        [sharedWithChild.title, sharedWithParent.title],
      ],
      [
        "A sub-department member sees only the one shared with its own department",
        childMember,
        [sharedWithChild.title],
      ],
    ] as const) {
      await test.step(label, async () => {
        const { context, page } = await newSignedInPage(browser, user);
        try {
          expect((await listedTitles(page, prefix)).sort()).toEqual(
            [...expected].sort(),
          );
        } finally {
          await context.close();
        }
      });
    }
  });

  test("leaving with unsaved department changes asks first; confirming leaves without saving them", async ({
    page,
  }) => {
    const facilityId = getFacilityId();
    const title = `QV2 Dept Unsaved ${faker.string.alphanumeric(8)}`;
    const questionnaire = await seedQuestionnaire(title);
    const detailPath = `${listPath(facilityId)}/${questionnaire.id}`;
    const department = "Pulmonology";
    const card = departmentCards(page).filter({ hasText: department });

    await page.goto(detailPath);
    await selectDepartment(page, page, department, { multiple: true });
    await expect(card).toBeVisible();

    await test.step("Cancel asks first; dismissing keeps the selection", async () => {
      let prompt = "";
      page.once("dialog", (dialog: Dialog) => {
        prompt = dialog.message();
        void dialog.dismiss();
      });
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect.poll(() => prompt).toBe(UNSAVED_PROMPT);
      await expect(page).toHaveURL(new RegExp(`${detailPath}$`));
      await expect(card).toBeVisible();
      await expect(saveButton(page)).toBeEnabled();
    });

    await test.step("Confirming leaves for the list and saves no department", async () => {
      page.once("dialog", (dialog: Dialog) => void dialog.accept());
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(page).toHaveURL(
        new RegExp(`${listPath(facilityId)}(\\?.*)?$`),
      );
      const saved = await apiRequest<{ count: number }>(
        `/api/v1/questionnaire/${questionnaire.id}/get_facility_organizations/`,
      );
      expect(saved.count).toBe(0);
      await page.goto(detailPath);
      await expect(departmentCards(page)).toHaveCount(0);
    });
  });
});

test.describe("Facility questionnaire departments for a read-only user", () => {
  test.use({ storageState: "tests/.auth/nurse.json" });

  test("a nurse sees the organizations-unavailable note instead of the department picker", async ({
    page,
  }) => {
    const facilityId = getFacilityId();
    const title = `QV2 Dept Read Only ${faker.string.alphanumeric(8)}`;
    const questionnaire = await seedQuestionnaire(title);

    await page.goto(`${listPath(facilityId)}/${questionnaire.id}`);
    await expect(
      page.getByRole("heading", { level: 1, name: title }),
    ).toBeVisible();
    await expect(
      page.getByText(
        "Organization settings are not available for this questionnaire in this view.",
      ),
    ).toBeVisible();
    await expect(departmentTrigger(page)).toBeHidden();
    await expect(saveButton(page)).toBeHidden();
  });
});
