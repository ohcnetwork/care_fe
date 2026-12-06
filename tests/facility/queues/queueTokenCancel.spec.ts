import { expect, test } from "@playwright/test";

import { FACILITY_TIME_ZONE } from "tests/helper/appointments";
import { openPatientHome } from "tests/helper/patientHome";
import {
  addBoardToken,
  boardTab,
  createQueueBoard,
  expectTabCount,
  expectTokenLabel,
  finishedRow,
  openTokenMenu,
  patientTokenCard,
  queueColumn,
  readTokenNow,
  servicePointSection,
  tokenCard,
  updateToken,
} from "tests/helper/queueBoard";

// Cancelling a token or marking it as entered in error from the queue board
// (flows/scheduling/token/cancel-token.mdx, steps 1-4) on the real backend.
// The appointment page's Cancel Token is covered by
// tests/facility/appointments/appointmentTokenActions.spec.ts.
test.use({
  storageState: "tests/.auth/user.json",
  timezoneId: FACILITY_TIME_ZONE,
});

test.describe("Cancelling tokens on the queue board", () => {
  test("cancels a waiting token: it moves to Finished and Serve Next skips it", async ({
    page,
    request,
  }) => {
    const board = await createQueueBoard(request);
    const [roomOne] = board.servicePoints;
    const cancelled = await addBoardToken(request, board);
    const next = await addBoardToken(request, board);

    await page.goto(board.path());
    const waiting = queueColumn(page, "Waiting");
    const card = tokenCard(waiting, cancelled.patientName);
    await expectTokenLabel(card, "Waiting", cancelled.number);
    const dialog = page.getByRole("alertdialog");
    const question = `Are you sure you want to cancel the token ${cancelled.number} for ${cancelled.patientName}? This action cannot be undone.`;

    await test.step("Dismissing the dialog keeps the token", async () => {
      // The card's menu also opens with a right-click.
      await card.click({ button: "right" });
      await page.getByRole("menuitem", { name: "Cancel Token" }).click();
      await expect(
        dialog.getByRole("heading", { name: "Cancel Token" }),
      ).toBeVisible();
      await expect(dialog).toContainText(question);
      await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(dialog).toBeHidden();
      await expectTokenLabel(card, "Waiting", cancelled.number);
      expect(
        (await readTokenNow(request, cancelled.token, board.facilityId)).status,
      ).toBe("CREATED");
    });

    await test.step("Confirming cancels it", async () => {
      const menu = await openTokenMenu(page, card);
      await menu.getByRole("menuitem", { name: "Cancel Token" }).click();
      await expect(dialog).toContainText(question);
      await dialog.getByRole("button", { name: "Cancel Token" }).click();
      await expect(dialog).toBeHidden();
      await expect(tokenCard(page, cancelled.patientName)).toHaveCount(0);
      await expectTabCount(page, "Ongoing", 1);
      await expectTabCount(page, "Finished", 1);
    });

    await test.step("Serve Next Patient does not take the cancelled token", async () => {
      const section = servicePointSection(page, roomOne.name);
      await section.getByRole("button", { name: "Serve Next Patient" }).click();
      await expectTokenLabel(
        tokenCard(section, next.patientName),
        "Serving",
        next.number,
      );
      expect(
        (await readTokenNow(request, cancelled.token, board.facilityId)).status,
      ).toBe("CANCELLED");
    });

    await test.step("The Finished tab lists it as Cancelled", async () => {
      await boardTab(page, "Finished").click();
      const row = finishedRow(page, cancelled.number);
      await expect(row.getByRole("cell")).toHaveText([
        cancelled.number,
        cancelled.patientName,
        "Encounter",
        "-",
        "Cancelled",
        "",
      ]);
    });

    await test.step("The patient's token list shows it as Cancelled", async () => {
      await openPatientHome(page, board.facilityId, cancelled.patientId);
      await expect(
        patientTokenCard(page, cancelled.number).getByText("Cancelled", {
          exact: true,
        }),
      ).toBeVisible();
    });
  });

  test("marks a served token as entered in error: it leaves both tabs", async ({
    page,
    request,
  }) => {
    const board = await createQueueBoard(request);
    const [roomOne] = board.servicePoints;
    const wrong = await addBoardToken(request, board);
    await updateToken(request, wrong.token, {
      status: "IN_PROGRESS",
      subQueueId: roomOne.id,
      facilityId: board.facilityId,
    });

    await page.goto(board.path());
    const section = servicePointSection(page, roomOne.name);
    const card = tokenCard(section, wrong.patientName);
    await expectTokenLabel(card, "Serving", wrong.number);

    const menu = await openTokenMenu(page, card);
    await menu
      .getByRole("menuitem", { name: "Mark as entered in error" })
      .click();
    const dialog = page.getByRole("alertdialog");
    await expect(
      dialog.getByRole("heading", { name: "Mark as entered in error" }),
    ).toBeVisible();
    await expect(dialog).toContainText(
      `Are you sure you want to mark the token ${wrong.number} for ${wrong.patientName} as entered in error? This action cannot be undone.`,
    );
    await dialog
      .getByRole("button", { name: "Mark as entered in error" })
      .click();
    await expect(dialog).toBeHidden();

    await expect(tokenCard(page, wrong.patientName)).toHaveCount(0);
    await expect(
      section.getByText("No patient is being served", { exact: true }),
    ).toBeVisible();
    await expectTabCount(page, "Ongoing", 0);
    expect(
      await readTokenNow(request, wrong.token, board.facilityId),
    ).toMatchObject({ status: "ENTERED_IN_ERROR" });

    await boardTab(page, "Finished").click();
    await expect(
      page.getByText("No tokens finished", { exact: true }),
    ).toBeVisible();
    await expect(finishedRow(page, wrong.number)).toHaveCount(0);

    await openPatientHome(page, board.facilityId, wrong.patientId);
    await expect(
      patientTokenCard(page, wrong.number).getByText("Entered in Error", {
        exact: true,
      }),
    ).toBeVisible();
  });

  test("the Finished count leaves out tokens entered in error", async ({
    page,
    request,
  }) => {
    test.fixme(
      true,
      "The Finished tab lists only Fulfilled and Cancelled tokens, but its count also adds Entered in Error ones: expected 0, shows 1 (src/pages/Facility/queues/ManageQueue.tsx:96-101 vs ManageQueueFinishedTab.tsx:39).",
    );
    const board = await createQueueBoard(request);
    const wrong = await addBoardToken(request, board);
    await updateToken(request, wrong.token, {
      status: "ENTERED_IN_ERROR",
      facilityId: board.facilityId,
    });

    await page.goto(board.path("completed"));
    await expect(
      page.getByText("No tokens finished", { exact: true }),
    ).toBeVisible();
    await expectTabCount(page, "Finished", 0);
  });
});
