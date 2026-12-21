import { faker } from "@faker-js/faker";
import { expect, type Page, test } from "@playwright/test";
import { createTestEncounter } from "tests/helper/encounter";
import { applyCustomDateFilterRange } from "tests/helper/multiFilter";
import { markResponseEnteredInError } from "tests/helper/observations";
import { createQuestionnaireEncounter } from "tests/helper/questionnaire";
import {
  adminDisplayName,
  answerRow,
  createResponseForm,
  listResponses,
  MILLIGRAM,
  openResponseActions,
  responseCard,
  responseListEntries,
  submitResponse,
  updatesCard,
} from "tests/helper/questionnaireResponses";
import { questionBlock } from "tests/helper/questionnaireV2";
import { expectToast } from "tests/helper/ui";
import { getFacilityId } from "tests/support/facilityId";

/**
 * Viewing questionnaire responses
 * (`flows/clinical/questionnaire-response/view-questionnaire-responses`):
 * the encounter Responses tab (list panel, cards, filters), entered-in-error
 * and amended responses, the small-screen drawer, the clinical history and
 * the patient Updates tab. Every test seeds its own patient and forms
 * through the API.
 *
 * The app differs from the v3.1 doc here: the filters are one Add Filter
 * control (Form, Author role, Date), and a response can be amended.
 */

test.use({ storageState: "tests/.auth/user.json" });

const patientPath = (patientId: string) =>
  `/facility/${getFacilityId()}/patient/${patientId}`;

/** The response cards on the right of the Responses tab, in list order. */
const responseCards = (page: Page) => page.locator('[id^="response-"]');

/** The applied filter row (opened from the compact Filters button). */
async function appliedFilter(page: Page, name: string) {
  await page
    .getByRole("group", { name: "Filters", exact: true })
    .getByRole("button", { name: /^Filters/ })
    .click();
  return page.getByRole("group", { name, exact: true });
}

async function filterByForm(page: Page, title: string) {
  await page
    .getByRole("group", { name: "Filters", exact: true })
    .getByRole("button", { name: "Add Filter", exact: true })
    .click();
  await page
    .getByRole("dialog", { name: "Add Filter", exact: true })
    .getByRole("option", { name: /^Form/ })
    .click();
  const picker = page.getByRole("dialog", { name: "Form", exact: true });
  await picker.getByRole("searchbox", { name: "Search Forms" }).fill(title);
  await picker.getByRole("menuitemradio", { name: title, exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(picker).toBeHidden();
}

test.describe("View questionnaire responses", () => {
  test("Responses tab lists responses newest first with filed by, notes and coded answers", async ({
    page,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(getFacilityId());
    const [formA, formB] = await Promise.all([
      createResponseForm({ title: `View A ${stamp}` }),
      createResponseForm({ title: `View B ${stamp}` }),
    ]);
    const note = `Reported by phone ${stamp}`;
    const oldest = await submitResponse(formA, {
      patientId,
      encounterId,
      answers: { complaint: `Cough ${stamp}`, unit: MILLIGRAM },
      notes: { complaint: note },
    });
    const middle = await submitResponse(formB, {
      patientId,
      encounterId,
      answers: { complaint: `Rash ${stamp}` },
    });
    const newest = await submitResponse(formA, {
      patientId,
      encounterId,
      answers: { complaint: `Fever ${stamp}`, pain: 4 },
    });
    const admin = await adminDisplayName();

    await test.step("g r opens the Responses tab", async () => {
      await page.goto(
        `${patientPath(patientId)}/encounter/${encounterId}/updates`,
      );
      await expect(
        page.getByRole("region", { name: "Quick Actions" }),
      ).toBeVisible();
      await page.keyboard.press("g");
      await page.keyboard.press("r");
      await expect(
        page.getByRole("tab", { name: "Responses", exact: true }),
      ).toHaveAttribute("aria-selected", "true");
      await expect(page).toHaveURL(
        new RegExp(`/encounter/${encounterId}/responses`),
      );
    });

    await test.step("the list panel names each response, its author and time, newest first", async () => {
      const entries = responseListEntries(page);
      await expect(entries).toHaveCount(3);
      const time = String.raw`\d{2}:\d{2} [AP]M; \d{2}/\d{2}/\d{4}$`;
      for (const [index, title] of [
        formA.title,
        formB.title,
        formA.title,
      ].entries()) {
        await expect(entries.nth(index)).toHaveAccessibleName(
          new RegExp(`^${title} filed by ${admin} ${time}`),
        );
      }
      const cards = responseCards(page);
      await expect(cards).toHaveCount(3);
      for (const [index, id] of [newest, middle, oldest].entries()) {
        await expect(cards.nth(index)).toHaveAttribute("id", `response-${id}`);
      }
    });

    await test.step("a card shows only the answers, with See Note and the code of a coded answer", async () => {
      const card = responseCard(page, oldest);
      await expect(answerRow(card, "Chief complaint")).toContainText(
        `Cough ${stamp}`,
      );
      await expect(answerRow(card, "Pain score")).toHaveCount(0);
      await expect(card).toContainText(`filed by ${admin}`);
      await expect(card).toContainText(
        /at \d{2}:\d{2} [AP]M; \d{2}\/\d{2}\/\d{4}/,
      );

      await expect(page.getByText(note)).toHaveCount(0);
      await answerRow(card, "Chief complaint")
        .getByRole("button", { name: "See Note" })
        .click();
      await expect(page.getByRole("dialog").getByText(note)).toBeVisible();
      await page.keyboard.press("Escape");

      const unit = answerRow(card, "Dose unit");
      await expect(unit).toContainText(MILLIGRAM.display);
      const code = unit.getByRole("button", {
        name: `System: ${MILLIGRAM.system}, Code: ${MILLIGRAM.code}`,
      });
      await code.hover();
      // The Base UI tooltip popup has no tooltip role.
      const tooltip = page.locator('[data-slot="tooltip-content"]');
      await expect(tooltip).toContainText("System");
      await expect(tooltip).toContainText(MILLIGRAM.system);
      await expect(tooltip).toContainText("Code");
      await expect(tooltip).toContainText(MILLIGRAM.code);

      const latest = responseCard(page, newest);
      await expect(answerRow(latest, "Pain score")).toContainText("4");
      await expect(answerRow(latest, "Dose unit")).toHaveCount(0);
      await expect(
        latest.getByRole("button", { name: "See Note" }),
      ).toHaveCount(0);
    });

    await test.step("selecting a list entry marks it and scrolls its card into view", async () => {
      const entry = responseListEntries(page).nth(2);
      await entry.click();
      await expect(page).toHaveURL(new RegExp(`responseId=${oldest}`));
      await expect(entry).toHaveAttribute("aria-current", "true");
      await expect(responseListEntries(page).nth(0)).not.toHaveAttribute(
        "aria-current",
      );
      await expect(responseCard(page, oldest)).toBeInViewport();
    });
  });

  test("filters by form from Add Filter and from a response title, and by date", async ({
    page,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(getFacilityId());
    const [formA, formB] = await Promise.all([
      createResponseForm({ title: `Filter A ${stamp}` }),
      createResponseForm({ title: `Filter B ${stamp}` }),
    ]);
    const answerA1 = `First A ${stamp}`;
    const answerB = `Only B ${stamp}`;
    const answerA2 = `Second A ${stamp}`;
    await submitResponse(formA, {
      patientId,
      encounterId,
      answers: { complaint: answerA1 },
    });
    const responseB = await submitResponse(formB, {
      patientId,
      encounterId,
      answers: { complaint: answerB },
    });
    await submitResponse(formA, {
      patientId,
      encounterId,
      answers: { complaint: answerA2 },
    });
    const cards = responseCards(page);

    await page.goto(
      `${patientPath(patientId)}/encounter/${encounterId}/responses`,
    );
    await expect(cards).toHaveCount(3);

    await test.step("Add Filter → Form shows only that form's responses", async () => {
      await filterByForm(page, formA.title);
      await expect(page).toHaveURL(new RegExp(`questionnaire=${formA.id}`));
      await expect(cards).toHaveCount(2);
      await expect(page.getByText(answerA1, { exact: true })).toBeVisible();
      await expect(page.getByText(answerA2, { exact: true })).toBeVisible();
      await expect(page.getByText(answerB, { exact: true })).toHaveCount(0);
      await expect(responseListEntries(page)).toHaveCount(2);
    });

    await test.step("Remove filter lists every response again", async () => {
      const applied = await appliedFilter(page, "Form");
      await expect(applied).toContainText(formA.title);
      await applied.getByRole("button", { name: "Remove filter" }).click();
      await expect
        .poll(() => new URL(page.url()).searchParams.get("questionnaire"))
        .toBeNull();
      await page.keyboard.press("Escape");
      await expect(cards).toHaveCount(3);
    });

    await test.step("a response title filters by its form", async () => {
      await responseCard(page, responseB)
        .getByText(formB.title, { exact: true })
        .click();
      await expect(page).toHaveURL(new RegExp(`questionnaire=${formB.id}`));
      await expect(cards).toHaveCount(1);
      await expect(page.getByText(answerB, { exact: true })).toBeVisible();
      await expect(page.getByText(answerA2, { exact: true })).toHaveCount(0);
      const applied = await appliedFilter(page, "Form");
      await expect(applied).toContainText(formB.title);
      await applied.getByRole("button", { name: "Remove filter" }).click();
      await page.keyboard.press("Escape");
      await expect(cards).toHaveCount(3);
    });

    await test.step("a date range without responses shows No responses found, and stays in the URL", async () => {
      await applyCustomDateFilterRange(
        page,
        /^Date/,
        "2020-01-01",
        "2020-01-31",
      );
      await expect(page).toHaveURL(/created_date_after=2020-01-01/);
      await expect(page).toHaveURL(/created_date_before=2020-01-31/);
      const panel = page.getByRole("tabpanel", { name: "Responses" });
      await expect(panel.getByText("No responses found")).toHaveCount(2);
      await expect(cards).toHaveCount(0);

      await page.reload();
      await expect(panel.getByText("No responses found")).toHaveCount(2);
      await expect(page).toHaveURL(/created_date_after=2020-01-01/);
    });
  });

  test("an entered-in-error response is faded, collapsed and expands on its header", async ({
    page,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(getFacilityId());
    const form = await createResponseForm({ title: `Error view ${stamp}` });
    const wrong = await submitResponse(form, {
      patientId,
      encounterId,
      answers: { complaint: `Wrong patient ${stamp}` },
    });
    const valid = await submitResponse(form, {
      patientId,
      encounterId,
      answers: { complaint: `Right patient ${stamp}` },
    });
    await markResponseEnteredInError(patientId, wrong);

    await test.step("Open the encounter's Responses tab", async () => {
      await page.goto(
        `${patientPath(patientId)}/encounter/${encounterId}/responses`,
      );
    });

    const card = responseCard(page, wrong);

    await test.step("The entered-in-error response is faded and collapsed, with no actions", async () => {
      await expect(
        card.getByText("Entered in Error", { exact: true }),
      ).toBeVisible();
      await expect(
        card
          .locator('[data-slot="card"]')
          .filter({ hasText: "Entered in Error" })
          .last(),
      ).toHaveCSS("opacity", "0.7");
      await expect(answerRow(card, "Chief complaint")).toHaveCount(0);
      await expect(
        card.getByRole("button", { name: "More Actions" }),
      ).toHaveCount(0);
    });

    await test.step("The valid response next to it stays open, with its actions", async () => {
      // The valid response next to it stays open, with its actions.
      const validCard = responseCard(page, valid);
      await expect(answerRow(validCard, "Chief complaint")).toContainText(
        `Right patient ${stamp}`,
      );
      await expect(validCard.getByText("Entered in Error")).toHaveCount(0);
      await expect(
        validCard.getByRole("button", { name: "More Actions" }),
      ).toBeVisible();
    });

    await test.step("Its header expands and collapses it", async () => {
      await card.getByText(form.title, { exact: true }).click();
      await expect(answerRow(card, "Chief complaint")).toContainText(
        `Wrong patient ${stamp}`,
      );
      // Its title does not filter the list.
      expect(new URL(page.url()).searchParams.get("questionnaire")).toBeNull();
      await card.getByText(form.title, { exact: true }).click();
      await expect(answerRow(card, "Chief complaint")).toHaveCount(0);
    });
  });

  test("the clinical history keeps an entered-in-error response faded and collapsed, with no print or other actions", async ({
    page,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(getFacilityId());
    const form = await createResponseForm({ title: `History error ${stamp}` });
    const wrong = await submitResponse(form, {
      patientId,
      encounterId,
      answers: { complaint: `Wrong patient ${stamp}` },
    });
    const valid = await submitResponse(form, {
      patientId,
      encounterId,
      answers: { complaint: `Right patient ${stamp}` },
    });
    await markResponseEnteredInError(patientId, wrong);

    await test.step("Open the clinical history's Responses", async () => {
      await page.goto(`${patientPath(patientId)}/history/responses`);
      await expect(responseCards(page)).toHaveCount(2);
    });

    const card = responseCard(page, wrong);

    await test.step("The entered-in-error response is listed faded and collapsed, with no actions", async () => {
      await expect(
        card.getByText("Entered in Error", { exact: true }),
      ).toBeVisible();
      await expect(
        card
          .locator('[data-slot="card"]')
          .filter({ hasText: "Entered in Error" })
          .last(),
      ).toHaveCSS("opacity", "0.7");
      await expect(answerRow(card, "Chief complaint")).toHaveCount(0);
      // No menu, so no Print this response, Print all or Mark as entered in error.
      await expect(
        card.getByRole("button", { name: "More Actions" }),
      ).toHaveCount(0);
    });

    await test.step("The valid response stays open, and its menu offers only printing", async () => {
      const validCard = responseCard(page, valid);
      await expect(answerRow(validCard, "Chief complaint")).toContainText(
        `Right patient ${stamp}`,
      );
      await expect(validCard.getByText("Entered in Error")).toHaveCount(0);
      const menu = await openResponseActions(validCard);
      await expect(
        menu.getByRole("menuitem", { name: "Print this response" }),
      ).toBeVisible();
      await expect(
        menu.getByRole("menuitem", {
          name: `Print all ${form.title} responses`,
        }),
      ).toBeVisible();
      await expect(
        menu.getByRole("menuitem", { name: "Mark as entered in error" }),
      ).toHaveCount(0);
      await page.keyboard.press("Escape");
    });

    await test.step("Its header still expands it to show the answer, still with no actions", async () => {
      await card.getByText(form.title, { exact: true }).click();
      await expect(answerRow(card, "Chief complaint")).toContainText(
        `Wrong patient ${stamp}`,
      );
      await expect(
        card.getByRole("button", { name: "More Actions" }),
      ).toHaveCount(0);
    });
  });

  test("an amended response shows its new answers, and the original is entered in error", async ({
    page,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(getFacilityId());
    const form = await createResponseForm({ title: `Amend view ${stamp}` });
    const original = await submitResponse(form, {
      patientId,
      encounterId,
      answers: { complaint: `Headache ${stamp}`, pain: 6 },
    });

    await test.step("Amend response opens the form", async () => {
      await page.goto(
        `${patientPath(patientId)}/encounter/${encounterId}/responses`,
      );
      const menu = await openResponseActions(responseCard(page, original));
      await menu.getByRole("menuitem", { name: "Amend response" }).click();
      await expect(
        page.getByText("Amending a submitted response"),
      ).toBeVisible();
    });

    await test.step("Change the pain score and save", async () => {
      const pain = questionBlock(page, "Pain score").getByRole("spinbutton");
      await expect(pain).toHaveValue("6");
      await pain.fill("3");
      await page
        .getByRole("button", { name: "Save Changes", exact: true })
        .click();
      await expectToast(page, "Response amended");
      await expect(page).toHaveURL(
        new RegExp(`/encounter/${encounterId}/responses`),
      );
    });

    await test.step("The amended response comes first; the original is entered in error", async () => {
      const [amended] = await listResponses(patientId, {
        status: "completed",
      });
      expect(amended.id).not.toBe(original);
      const cards = responseCards(page);
      await expect(cards).toHaveCount(2);
      await expect(cards.nth(0)).toHaveAttribute(
        "id",
        `response-${amended.id}`,
      );
      const amendedCard = responseCard(page, amended.id);
      await expect(answerRow(amendedCard, "Pain score")).toContainText("3");
      await expect(answerRow(amendedCard, "Chief complaint")).toContainText(
        `Headache ${stamp}`,
      );
      const originalCard = responseCard(page, original);
      await expect(originalCard.getByText("Entered in Error")).toBeVisible();
      await expect(answerRow(originalCard, "Pain score")).toHaveCount(0);
    });
  });

  test("a small screen opens the list with View Responses", async ({
    page,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const { patientId, encounterId } =
      await createQuestionnaireEncounter(getFacilityId());
    const form = await createResponseForm({ title: `Mobile ${stamp}` });
    const older = await submitResponse(form, {
      patientId,
      encounterId,
      answers: { complaint: `Older ${stamp}` },
    });
    await submitResponse(form, {
      patientId,
      encounterId,
      answers: { complaint: `Newer ${stamp}` },
    });

    await test.step("On a small screen the list panel is not shown", async () => {
      await page.setViewportSize({ width: 375, height: 812 });
      await page.goto(
        `${patientPath(patientId)}/encounter/${encounterId}/responses`,
      );
      await expect(responseCards(page)).toHaveCount(2);
      // The list panel is in a drawer on a small screen.
      await expect(responseListEntries(page)).toHaveCount(0);
    });

    await test.step("View Responses opens the list, and an entry scrolls to its card", async () => {
      await page.getByRole("button", { name: "View Responses" }).click();
      const drawer = page.getByRole("dialog");
      const entries = drawer.getByRole("button", { name: / filed by / });
      await expect(entries).toHaveCount(2);
      await entries.nth(1).click();
      await expect(drawer).toBeHidden();
      await expect(page).toHaveURL(new RegExp(`responseId=${older}`));
      await expect(responseCard(page, older)).toBeInViewport();
    });
  });

  test("clinical history lists every encounter's responses; Updates lists only patient forms", async ({
    page,
  }) => {
    const stamp = faker.string.alphanumeric(8);
    const facilityId = getFacilityId();
    const { patientId, encounterId: firstEncounter } =
      await createQuestionnaireEncounter(facilityId);
    const secondEncounter = await createTestEncounter(facilityId, patientId);
    const [encounterForm, patientForm] = await Promise.all([
      createResponseForm({ title: `History enc ${stamp}` }),
      createResponseForm({
        title: `History pt ${stamp}`,
        subjectType: "patient",
      }),
    ]);
    const firstAnswer = `First visit ${stamp}`;
    const secondAnswer = `Second visit ${stamp}`;
    const patientAnswer = `At home ${stamp}`;
    await submitResponse(encounterForm, {
      patientId,
      encounterId: firstEncounter,
      answers: { complaint: firstAnswer },
    });
    await submitResponse(encounterForm, {
      patientId,
      encounterId: secondEncounter,
      answers: { complaint: secondAnswer },
    });
    await submitResponse(patientForm, {
      patientId,
      answers: { complaint: patientAnswer },
    });

    await test.step("an encounter's Responses tab lists only its own responses", async () => {
      await page.goto(
        `${patientPath(patientId)}/encounter/${secondEncounter}/responses`,
      );
      await expect(page.getByText(secondAnswer, { exact: true })).toBeVisible();
      await expect(responseCards(page)).toHaveCount(1);
      await expect(page.getByText(firstAnswer, { exact: true })).toHaveCount(0);
      await expect(page.getByText(patientAnswer, { exact: true })).toHaveCount(
        0,
      );
    });

    await test.step("Clinical History in the encounter bar lists both encounters' responses", async () => {
      await page
        .getByRole("region", { name: "Encounter" })
        .getByRole("link", { name: "Clinical History" })
        .click();
      await expect(page).toHaveURL(
        new RegExp(`/patient/${patientId}/history/responses`),
      );
      await expect(
        page.getByRole("tab", { name: "Responses", exact: true }),
      ).toHaveAttribute("aria-selected", "true");
      await expect(page.getByText(secondAnswer, { exact: true })).toBeVisible();
      await expect(page.getByText(firstAnswer, { exact: true })).toBeVisible();
      await expect(responseCards(page)).toHaveCount(2);
      await expect(page.getByText(patientAnswer, { exact: true })).toHaveCount(
        0,
      );
    });

    await test.step("the patient's Updates tab lists only the patient form", async () => {
      await page.goto(`${patientPath(patientId)}/updates`);
      await expect(page.getByRole("tab", { name: "Updates" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      const card = updatesCard(page, patientForm.title);
      await expect(answerRow(card, "Chief complaint")).toContainText(
        patientAnswer,
      );
      await expect(page.getByText(firstAnswer, { exact: true })).toHaveCount(0);
      await expect(page.getByText(secondAnswer, { exact: true })).toHaveCount(
        0,
      );
    });
  });
});
