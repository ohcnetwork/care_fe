import { faker } from "@faker-js/faker";
import { expect, type Page, type Request, test } from "@playwright/test";
import { setEncounterStatus } from "tests/helper/encounter";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import {
  createResponseForm,
  doctorPermissionsWithout,
  listResponses,
  type ResponseForm,
} from "tests/helper/questionnaireResponses";
import { questionBlock } from "tests/helper/questionnaireV2";
import {
  apiLogin,
  apiRequest,
  createRoleUser,
  newSignedInPage,
} from "tests/helper/roleUser";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

/**
 * Filling an encounter form (`flows/clinical/questionnaire-response/fill-a-form`):
 * the Forms dialog and its favourites, and the saves Care refuses — nothing
 * answered, a required question left blank, a closed encounter, and a user
 * without "Can submit questionnaire about patient encounters".
 */

test.use({ storageState: "tests/.auth/user.json" });

const encounterPath = (patientId: string, encounterId: string) =>
  `/facility/${getFacilityId()}/patient/${patientId}/encounter/${encounterId}`;

/** Records the questionnaire submissions the page sends. */
function trackSubmissions(page: Page): Request[] {
  const submissions: Request[] = [];
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      new URL(request.url()).pathname === "/api/v1/batch_requests/"
    ) {
      submissions.push(request);
    }
  });
  return submissions;
}

const saveChanges = (page: Page) =>
  page.getByRole("button", { name: "Save Changes", exact: true });

async function openFillPage(
  page: Page,
  patientId: string,
  encounterId: string,
  form: ResponseForm,
) {
  await page.goto(
    `${encounterPath(patientId, encounterId)}/questionnaire/${form.id}`,
  );
  await expect(
    page.getByRole("heading", { name: form.title, level: 2 }),
  ).toBeVisible();
}

test.describe("Fill an encounter form", () => {
  test("f opens Forms; starred forms show below the quick actions, and a sixth star is refused", async ({
    browser,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const forms = await Promise.all(
      [1, 2, 3, 4, 5, 6].map((index) =>
        createResponseForm({
          title: `Favourite ${stamp} ${index}`,
          visibleToFacilityStaff: true,
        }),
      ),
    );
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(getFacilityId());
    // Favourites belong to the user, so a user of its own keeps other specs'
    // favourites out of this list (and this test's out of theirs).
    const doctor = await createRoleUser({ role: "Doctor" });
    const { context, page } = await newSignedInPage(browser, doctor);
    try {
      await page.goto(`${encounterPath(patientId, encounterId)}/updates`);
      const quickActions = page.getByRole("region", { name: "Quick Actions" });
      await expect(
        quickActions.getByRole("button", { name: "Forms" }),
      ).toBeVisible();

      const dialog = page.getByRole("dialog", { name: "Forms", exact: true });
      const options = dialog.getByRole("option", {
        name: `Favourite ${stamp}`,
      });
      const option = (index: number) =>
        dialog.getByRole("option", { name: forms[index].title });

      await test.step("f opens the Forms dialog", async () => {
        await page.keyboard.press("f");
        await expect(dialog).toBeVisible();
        await dialog
          .getByPlaceholder("Search Forms")
          .fill(`Favourite ${stamp}`);
        await expect(options).toHaveCount(6);
      });

      await test.step("five forms can be starred; the sixth shows the limit", async () => {
        for (const index of [0, 1, 2, 3, 4]) {
          await option(index)
            .getByRole("button", { name: "Add to favorites" })
            .click();
          await expect(
            option(index).getByRole("button", {
              name: "Remove from favorites",
            }),
          ).toBeEnabled();
        }
        await option(5)
          .getByRole("button", { name: "Add to favorites" })
          .click();
        await expectToast(
          page,
          "You've reached the limit. Only 5 forms can be favourited.",
        );
        await expect(
          option(5).getByRole("button", { name: "Add to favorites" }),
        ).toBeVisible();
        await dialog
          .getByRole("button", { name: "Close", exact: true })
          .click();
        await expect(dialog).toBeHidden();
      });

      const favourites = page.getByRole("region", { name: "Favorite Forms" });

      await test.step("the starred forms are links below the quick actions", async () => {
        for (const index of [0, 1, 2, 3, 4]) {
          await expect(
            favourites.getByRole("link", { name: forms[index].title }),
          ).toBeVisible();
        }
        await expect(
          favourites.getByRole("link", { name: forms[5].title }),
        ).toHaveCount(0);
      });

      await test.step("Remove from favorites drops the link", async () => {
        await page.keyboard.press("f");
        await dialog
          .getByPlaceholder("Search Forms")
          .fill(`Favourite ${stamp}`);
        await option(0)
          .getByRole("button", { name: "Remove from favorites" })
          .click();
        await expect(
          option(0).getByRole("button", { name: "Add to favorites" }),
        ).toBeEnabled();
        await dialog
          .getByRole("button", { name: "Close", exact: true })
          .click();
        await expect(dialog).toBeHidden();
        await expect(
          favourites.getByRole("link", { name: forms[0].title }),
        ).toHaveCount(0);
        await expect(favourites.getByRole("link")).toHaveCount(4);
      });

      await test.step("a favourite link opens its form", async () => {
        await favourites.getByRole("link", { name: forms[1].title }).click();
        await expect(page).toHaveURL(
          new RegExp(`/encounter/${encounterId}/questionnaire/${forms[1].id}`),
        );
        await expect(
          page.getByRole("heading", { name: forms[1].title, level: 2 }),
        ).toBeVisible();
      });
    } finally {
      await context.close();
      // Favourites are per user: clear the ones this test left.
      const { headers } = await apiLogin(doctor);
      await Promise.allSettled(
        forms.map(({ id }) =>
          apiRequest(`/api/v1/questionnaire/${id}/remove_favorite/`, {
            body: { favorite_list: "favorites_form" },
            headers,
          }),
        ),
      );
    }
  });

  test("a form with nothing answered is refused without a request", async ({
    page,
  }) => {
    const form = await createResponseForm();
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(getFacilityId());
    const submissions = trackSubmissions(page);

    const fillUrl = await test.step("Open the form", async () => {
      await openFillPage(page, patientId, encounterId, form);
      return page.url();
    });

    await test.step("Save with nothing answered", async () => {
      await saveChanges(page).click();
    });

    await test.step("The save is refused without a request", async () => {
      await expectToast(
        page,
        "Nothing to submit yet — answer at least one question",
      );
      await expect(page).toHaveURL(fillUrl);
      expect(submissions).toHaveLength(0);
      expect(await listResponses(patientId)).toHaveLength(0);
    });
  });

  test("a required question left blank is refused without a request", async ({
    page,
  }) => {
    const form = await createResponseForm({ requireComplaint: true });
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(getFacilityId());
    const submissions = trackSubmissions(page);
    const complaint = questionBlock(page, "Chief complaint");

    const fillUrl = await test.step("Open the form", async () => {
      await openFillPage(page, patientId, encounterId, form);
      return page.url();
    });

    await test.step("Answer only the optional question and save", async () => {
      await questionBlock(page, "Pain score").getByRole("spinbutton").fill("5");
      await saveChanges(page).click();
    });

    await test.step("The save is refused and names the required question", async () => {
      await expectToast(page, "Validation failed");
      await expect(complaint.getByText("This field is required")).toBeVisible();
      await expect(complaint.getByRole("textbox")).toHaveAccessibleDescription(
        "This field is required",
      );
      await expect(
        questionBlock(page, "Pain score").getByText("This field is required"),
      ).toHaveCount(0);
      await expect(page).toHaveURL(fillUrl);
      expect(submissions).toHaveLength(0);
      expect(await listResponses(patientId)).toHaveLength(0);
    });

    await test.step("Answering it lets the same session save", async () => {
      await complaint.getByRole("textbox").fill("Breathless at night");
      await saveChanges(page).click();
      await expectToast(page, "Questionnaire submitted successfully");
      await expect(page).toHaveURL(/\/updates$/);
      expect(await listResponses(patientId)).toHaveLength(1);
    });
  });

  test("a closed encounter hides Forms and refuses a save from the fill URL", async ({
    page,
  }) => {
    const form = await createResponseForm();
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(getFacilityId());
    await setEncounterStatus(encounterId, "completed");

    await test.step("The closed encounter hides Forms", async () => {
      await page.goto(`${encounterPath(patientId, encounterId)}/updates`);
      await expect(page.getByRole("tab", { name: "Overview" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect(
        page.getByRole("button", { name: "Status History: Completed" }),
      ).toBeVisible();
      await expect(
        page.getByRole("region", { name: "Quick Actions" }),
      ).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Forms" })).toHaveCount(0);
    });

    const fillUrl = await test.step("Open the fill page directly", async () => {
      // The fill page has no closed-encounter guard; the server refuses.
      await openFillPage(page, patientId, encounterId, form);
      return page.url();
    });

    await test.step("Answer and save", async () => {
      await questionBlock(page, "Chief complaint")
        .getByRole("textbox")
        .fill("Answer after closing");
      await saveChanges(page).click();
    });

    await test.step("The server refuses the save and the answer is kept", async () => {
      await expectToast(page, "Failed to submit questionnaire");
      await expect(
        page
          .getByRole("alert")
          .filter({ hasText: "Failed to submit questionnaire" }),
      ).toBeVisible();
      await expect(page).toHaveURL(fillUrl);
      await expect(
        questionBlock(page, "Chief complaint").getByRole("textbox"),
      ).toHaveValue("Answer after closing");
      expect(await listResponses(patientId)).toHaveLength(0);
    });
  });

  test("a user without permission to submit encounter forms sees Forms, but the save is refused", async ({
    browser,
  }) => {
    const form = await createResponseForm({ visibleToFacilityStaff: true });
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(getFacilityId());
    const user = await createRoleUser({
      permissions: await doctorPermissionsWithout(
        "can_submit_encounter_questionnaire",
      ),
    });
    const { context, page } = await newSignedInPage(browser, user);
    try {
      const fillUrl = await test.step("Open the form from Forms", async () => {
        await page.goto(`${encounterPath(patientId, encounterId)}/updates`);
        await page
          .getByRole("region", { name: "Quick Actions" })
          .getByRole("button", { name: "Forms" })
          .click();
        const dialog = page.getByRole("dialog", { name: "Forms", exact: true });
        await dialog.getByPlaceholder("Search Forms").fill(form.title);
        await dialog.getByRole("option", { name: form.title }).click();
        await expect(
          page.getByRole("heading", { name: form.title, level: 2 }),
        ).toBeVisible();
        return page.url();
      });

      await test.step("Answer and save", async () => {
        await questionBlock(page, "Chief complaint")
          .getByRole("textbox")
          .fill("Answer without permission");
        await saveChanges(page).click();
      });

      await test.step("The save is refused", async () => {
        await expectToast(page, "Failed to submit questionnaire");
        await expect(
          page
            .getByRole("alert")
            .filter({ hasText: "Failed to submit questionnaire" }),
        ).toBeVisible();
        await expect(page).toHaveURL(fillUrl);
        expect(await listResponses(patientId)).toHaveLength(0);
      });
    } finally {
      await context.close();
    }
  });
});
