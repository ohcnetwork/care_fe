import { expect, test } from "@playwright/test";

import { FACILITY_TIME_ZONE } from "tests/helper/appointments";
import {
  addBoardToken,
  awaitingRecallButton,
  awaitingRecallCount,
  boardTab,
  chooseTokenAction,
  createQueueBoard,
  expectTabCount,
  expectTokenLabel,
  finishedRow,
  openTokenMenu,
  queueColumn,
  readTokenNow,
  serveNext,
  servicePointSection,
  tokenCard,
  updateToken,
} from "tests/helper/queueBoard";
import { expectToast } from "tests/helper/ui";

// Moving a token in the queue (flows/scheduling/token/move-token.mdx) on
// the real backend, on a board of the test's own with two service points.
test.use({
  storageState: "tests/.auth/user.json",
  timezoneId: FACILITY_TIME_ZONE,
});

test.describe("Moving tokens on the queue board", () => {
  test("moves a token through serving, reassigning, calling and back to waiting", async ({
    page,
    request,
  }) => {
    const board = await createQueueBoard(request);
    const [roomOne, roomTwo] = board.servicePoints;
    const moved = await addBoardToken(request, board);

    await page.goto(board.path());
    const waiting = queueColumn(page, "Waiting");
    const sectionOne = servicePointSection(page, roomOne.name);
    const sectionTwo = servicePointSection(page, roomTwo.name);

    await test.step("A waiting token offers in-service and call moves for each service point", async () => {
      const card = tokenCard(waiting, moved.patientName);
      await expectTokenLabel(card, "Waiting", moved.number);
      const menu = await openTokenMenu(page, card);
      for (const room of [roomOne, roomTwo]) {
        await expect(
          menu.getByRole("menuitem", {
            name: `Mark as In-service to ${room.name}`,
          }),
        ).toBeVisible();
        await expect(
          menu.getByRole("menuitem", { name: `Call to ${room.name}` }),
        ).toBeVisible();
      }
      for (const absent of [
        "Move to Waiting",
        "Move to Calling",
        "Mark as Now Serving",
      ]) {
        await expect(
          menu.getByRole("menuitem", { name: absent, exact: true }),
        ).toHaveCount(0);
      }
      await menu
        .getByRole("menuitem", {
          name: `Mark as In-service to ${roomOne.name}`,
        })
        .click();
      await expectTokenLabel(
        tokenCard(sectionOne, moved.patientName),
        "Serving",
        moved.number,
      );
      await expect(tokenCard(waiting, moved.patientName)).toHaveCount(0);
    });

    await test.step("A served token can be reassigned, but not to its own service point", async () => {
      const card = tokenCard(sectionOne, moved.patientName);
      const menu = await openTokenMenu(page, card);
      await expect(
        menu.getByRole("menuitem", { name: `Reassign to ${roomOne.name}` }),
      ).toHaveCount(0);
      await expect(
        menu.getByRole("menuitem", { name: `Call to ${roomOne.name}` }),
      ).toHaveCount(0);
      for (const item of [
        "Move to Calling",
        "Move to Awaiting Recall",
        "Move to Waiting",
        `Call to ${roomTwo.name}`,
      ]) {
        await expect(
          menu.getByRole("menuitem", { name: item, exact: true }),
        ).toBeVisible();
      }
      await menu
        .getByRole("menuitem", { name: `Reassign to ${roomTwo.name}` })
        .click();
      await expectTokenLabel(
        tokenCard(sectionTwo, moved.patientName),
        "Serving",
        moved.number,
      );
      await expect(tokenCard(sectionOne, moved.patientName)).toHaveCount(0);
    });

    await test.step("Move to Calling keeps it at the service point as Call Next", async () => {
      await chooseTokenAction(
        page,
        tokenCard(sectionTwo, moved.patientName),
        "Move to Calling",
      );
      // The card moves from Now Serving to the calls of the same service
      // point, each a list of its own that reloads on its own: wait until
      // Now Serving has let it go, then read the one card left.
      await expect(
        sectionTwo.getByText("No patient is being served", { exact: true }),
      ).toBeVisible();
      await expectTokenLabel(
        tokenCard(sectionTwo, moved.patientName),
        "Call Next",
        moved.number,
      );
    });

    await test.step("Call to another service point moves the call there", async () => {
      await chooseTokenAction(
        page,
        tokenCard(sectionTwo, moved.patientName),
        `Call to ${roomOne.name}`,
      );
      await expectTokenLabel(
        tokenCard(sectionOne, moved.patientName),
        "Call Next",
        moved.number,
      );
      await expect(tokenCard(sectionTwo, moved.patientName)).toHaveCount(0);
    });

    await test.step("Move to Waiting puts it back in the Waiting column", async () => {
      await chooseTokenAction(
        page,
        tokenCard(sectionOne, moved.patientName),
        "Move to Waiting",
      );
      await expectTokenLabel(
        tokenCard(waiting, moved.patientName),
        "Waiting",
        moved.number,
      );
      for (const section of [sectionOne, sectionTwo]) {
        await expect(tokenCard(section, moved.patientName)).toHaveCount(0);
      }
      expect(
        await readTokenNow(request, moved.token, board.facilityId),
      ).toMatchObject({ status: "CREATED" });
      expect(
        (await readTokenNow(request, moved.token, board.facilityId)).sub_queue,
      ).toBeFalsy();
    });
  });

  test("sets a served token aside for re-call and calls it back from Awaiting Re-Call", async ({
    page,
    request,
  }) => {
    const board = await createQueueBoard(request);
    const [roomOne, roomTwo] = board.servicePoints;
    const recalled = await addBoardToken(request, board);
    await updateToken(request, recalled.token, {
      status: "IN_PROGRESS",
      subQueueId: roomOne.id,
      facilityId: board.facilityId,
    });

    await page.goto(board.path());
    const sectionOne = servicePointSection(page, roomOne.name);
    await expect(awaitingRecallButton(page)).toBeDisabled();
    await expect(awaitingRecallCount(page)).toHaveText("0");

    await test.step("Move to Awaiting Recall takes it off its service point", async () => {
      await chooseTokenAction(
        page,
        tokenCard(sectionOne, recalled.patientName),
        "Move to Awaiting Recall",
      );
      await expect(tokenCard(page, recalled.patientName)).toHaveCount(0);
      await expect(awaitingRecallCount(page)).toHaveText("1");
      await expect(awaitingRecallButton(page)).toBeEnabled();
      await expectTabCount(page, "Ongoing", 1);
    });

    const dialog = page.getByRole("dialog", { name: "Awaiting Re-Call" });

    await test.step("The dialog lists it as Recall; Call to keeps the dialog open", async () => {
      await awaitingRecallButton(page).click();
      const card = tokenCard(dialog, recalled.patientName);
      await expectTokenLabel(card, "Recall", recalled.number);
      await chooseTokenAction(page, card, `Call to ${roomTwo.name}`);
      await expect(dialog).toBeVisible();
      await expect(
        dialog.getByText("No tokens awaiting recall", { exact: true }),
      ).toBeVisible();
      // The card that had focus is gone, so close with the dialog's button.
      await dialog.getByRole("button", { name: "Close" }).click();
      await expect(dialog).toBeHidden();
      await expectTokenLabel(
        tokenCard(
          servicePointSection(page, roomTwo.name),
          recalled.patientName,
        ),
        "Call Next",
        recalled.number,
      );
      await expect(awaitingRecallCount(page)).toHaveText("0");
      await expect(awaitingRecallButton(page)).toBeDisabled();
    });

    await test.step("From the dialog, Mark as In-service serves it at once", async () => {
      await chooseTokenAction(
        page,
        tokenCard(
          servicePointSection(page, roomTwo.name),
          recalled.patientName,
        ),
        "Mark as Now Serving",
      );
      // The card moves from the calls to Now Serving, each a list of its own:
      // wait for both, so the next menu opens on the moved card, not on the
      // one being replaced.
      await expect(
        servicePointSection(page, roomTwo.name).getByText("Call Next:", {
          exact: true,
        }),
      ).toHaveCount(0);
      await expectTokenLabel(
        tokenCard(
          servicePointSection(page, roomTwo.name),
          recalled.patientName,
        ),
        "Serving",
        recalled.number,
      );
      await chooseTokenAction(
        page,
        tokenCard(
          servicePointSection(page, roomTwo.name),
          recalled.patientName,
        ),
        "Move to Awaiting Recall",
      );
      await expect(awaitingRecallCount(page)).toHaveText("1");
      await awaitingRecallButton(page).click();
      await chooseTokenAction(
        page,
        tokenCard(dialog, recalled.patientName),
        `Mark as In-service to ${roomOne.name}`,
      );
      await expect(
        dialog.getByText("No tokens awaiting recall", { exact: true }),
      ).toBeVisible();
      await dialog.getByRole("button", { name: "Close" }).click();
      await expect(dialog).toBeHidden();
      await expectTokenLabel(
        tokenCard(sectionOne, recalled.patientName),
        "Serving",
        recalled.number,
      );
    });
  });

  test("brings completed tokens back from the Finished tab", async ({
    page,
    request,
  }) => {
    const board = await createQueueBoard(request);
    const [roomOne] = board.servicePoints;
    const servedThere = await addBoardToken(request, board);
    const neverServed = await addBoardToken(request, board, { category: 1 });
    await updateToken(request, servedThere.token, {
      status: "FULFILLED",
      subQueueId: roomOne.id,
      facilityId: board.facilityId,
    });
    await updateToken(request, neverServed.token, {
      status: "FULFILLED",
      facilityId: board.facilityId,
    });

    await page.goto(board.path("completed"));
    await expectTabCount(page, "Finished", 2);
    const confirmDialog = page.getByRole("alertdialog");

    await test.step("A token of a service point goes back in service there", async () => {
      const row = finishedRow(page, servedThere.number);
      await expect(row).toContainText(roomOne.name);
      await row.getByRole("button", { name: "More Actions" }).click();
      await expect(
        page.getByRole("menuitem", { name: "Move back to waiting" }),
      ).toHaveCount(0);
      await page
        .getByRole("menuitem", { name: "Move back to In-service" })
        .click();
      await expect(
        confirmDialog.getByRole("heading", { name: "Move back to In-service" }),
      ).toBeVisible();
      await expect(confirmDialog).toContainText(
        `Are you sure you want to move the token ${servedThere.number} for ${servedThere.patientName} back to in service?`,
      );
      await confirmDialog.getByRole("button", { name: "Confirm" }).click();
      await expect(confirmDialog).toBeHidden();
      await expect(row).toHaveCount(0);
      await expectTabCount(page, "Finished", 1);
    });

    await test.step("A token without a service point goes back to waiting", async () => {
      const row = finishedRow(page, neverServed.number);
      await expect(row.getByRole("cell").nth(3)).toHaveText("-");
      await row.getByRole("button", { name: "More Actions" }).click();
      await expect(
        page.getByRole("menuitem", { name: "Move back to In-service" }),
      ).toHaveCount(0);
      await page
        .getByRole("menuitem", { name: "Move back to waiting" })
        .click();
      await expect(confirmDialog).toContainText(
        `Are you sure you want to move the token ${neverServed.number} for ${neverServed.patientName} back to waiting?`,
      );
      await confirmDialog.getByRole("button", { name: "Confirm" }).click();
      await expect(
        page.getByText("No tokens finished", { exact: true }),
      ).toBeVisible();
    });

    await test.step("On Ongoing, they are serving and waiting again", async () => {
      await boardTab(page, "Ongoing").click();
      await expectTabCount(page, "Ongoing", 2);
      await expectTokenLabel(
        tokenCard(
          servicePointSection(page, roomOne.name),
          servedThere.patientName,
        ),
        "Serving",
        servedThere.number,
      );
      await expectTokenLabel(
        tokenCard(queueColumn(page, "Waiting"), neverServed.patientName),
        "Waiting",
        neverServed.number,
      );
    });
  });

  test("a token taken by Serve Next cannot move to another service point until moved to waiting", async ({
    page,
    request,
  }) => {
    const board = await createQueueBoard(request);
    const [roomOne, roomTwo] = board.servicePoints;
    const taken = await addBoardToken(request, board);

    await page.goto(board.path());
    const sectionOne = servicePointSection(page, roomOne.name);
    await serveNext(page, roomOne.name);
    await expectTokenLabel(
      tokenCard(sectionOne, taken.patientName),
      "Serving",
      taken.number,
    );

    await test.step("Reassign is refused and the token stays", async () => {
      await chooseTokenAction(
        page,
        tokenCard(sectionOne, taken.patientName),
        `Reassign to ${roomTwo.name}`,
      );
      await expectToast(page, "Sub Queue already has a current token");
      await page.reload();
      await expectTokenLabel(
        tokenCard(servicePointSection(page, roomOne.name), taken.patientName),
        "Serving",
        taken.number,
      );
      expect(
        await readTokenNow(request, taken.token, board.facilityId),
      ).toMatchObject({
        status: "IN_PROGRESS",
        sub_queue: { id: roomOne.id },
      });
    });

    await test.step("After Move to Waiting, it can be called to the other service point", async () => {
      await chooseTokenAction(
        page,
        tokenCard(servicePointSection(page, roomOne.name), taken.patientName),
        "Move to Waiting",
      );
      const card = tokenCard(queueColumn(page, "Waiting"), taken.patientName);
      await expectTokenLabel(card, "Waiting", taken.number);
      await chooseTokenAction(page, card, `Call to ${roomTwo.name}`);
      await expectTokenLabel(
        tokenCard(servicePointSection(page, roomTwo.name), taken.patientName),
        "Call Next",
        taken.number,
      );
    });
  });
});
