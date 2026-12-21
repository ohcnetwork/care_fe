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
  readTokenNow,
  servicePointSection,
  tokenCard,
  updateToken,
} from "tests/helper/queueBoard";
import { getFacilityId } from "tests/support/facilityId";

// A finished token sent back for re-call from the queue board's Finished tab,
// as Staff.
test.use({
  storageState: "tests/.auth/staff.json",
  timezoneId: FACILITY_TIME_ZONE,
});

test("moves a fulfilled token to Awaiting Re-Call from the Finished tab and calls it again", async ({
  page,
  request,
}) => {
  // A board in the shared facility, where the staff user works.
  const board = await createQueueBoard(request, {
    facilityId: getFacilityId(),
  });
  const [roomOne, roomTwo] = board.servicePoints;
  const fulfilled = await addBoardToken(request, board);
  const alsoFinished = await addBoardToken(request, board, { category: 1 });
  const alreadyRecall = await addBoardToken(request, board);
  for (const { token } of [fulfilled, alsoFinished]) {
    await updateToken(request, token, {
      status: "FULFILLED",
      subQueueId: roomOne.id,
      facilityId: board.facilityId,
    });
  }
  await updateToken(request, alreadyRecall.token, {
    status: "UNFULFILLED",
    facilityId: board.facilityId,
  });

  await test.step("Ongoing shows one token awaiting re-call", async () => {
    await page.goto(board.path());
    await expect(awaitingRecallCount(page)).toHaveText("1");
  });

  await test.step("Move to Awaiting Recall takes it off Finished at once, without asking", async () => {
    await boardTab(page, "Finished").click();
    await expectTabCount(page, "Finished", 2);
    const row = finishedRow(page, fulfilled.number);
    await expect(row).toContainText("Fulfilled");
    await row.getByRole("button", { name: "More Actions" }).click();
    await page
      .getByRole("menuitem", { name: "Move to Awaiting Recall", exact: true })
      .click();
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    await expect(row).toHaveCount(0);
    await expect(finishedRow(page, alsoFinished.number)).toBeVisible();
    await expectTabCount(page, "Finished", 1);
    const moved = await readTokenNow(
      request,
      fulfilled.token,
      board.facilityId,
    );
    expect(moved.status).toBe("UNFULFILLED");
    expect(moved.sub_queue).toBeFalsy();
  });

  await test.step("The Awaiting Re-Call count on Ongoing goes up by one", async () => {
    await boardTab(page, "Ongoing").click();
    await expect(awaitingRecallCount(page)).toHaveText("2");
  });

  await test.step("From the dialog it is called to a service point", async () => {
    await awaitingRecallButton(page).click();
    const dialog = page.getByRole("dialog", { name: "Awaiting Re-Call" });
    const card = tokenCard(dialog, fulfilled.patientName);
    await expectTokenLabel(card, "Recall", fulfilled.number);
    await chooseTokenAction(page, card, `Call to ${roomTwo.name}`);
    await expect(tokenCard(dialog, fulfilled.patientName)).toHaveCount(0);
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(dialog).toBeHidden();
    await expectTokenLabel(
      tokenCard(servicePointSection(page, roomTwo.name), fulfilled.patientName),
      "Call Next",
      fulfilled.number,
    );
    await expect(awaitingRecallCount(page)).toHaveText("1");
  });
});
