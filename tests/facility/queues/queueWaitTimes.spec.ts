import { expect, test } from "@playwright/test";

import { FACILITY_TIME_ZONE } from "tests/helper/appointments";
import { openPatientHome } from "tests/helper/patientHome";
import {
  addBoardToken,
  createQueueBoard,
  patientTokenCard,
  queueColumn,
  tokenCard,
  updateToken,
} from "tests/helper/queueBoard";

// The expected waits that the backend estimates, on the queue board and on
// the patient's token slip. No token of a new board is completed, so each
// visit counts with the default length of the backend (5 minutes). One
// service point is open, so one patient at a time is served.
test.use({
  storageState: "tests/.auth/user.json",
  timezoneId: FACILITY_TIME_ZONE,
});

test("shows expected waits on the board and the token slip, and lowers them when a token ahead is cancelled", async ({
  page,
  request,
}) => {
  const board = await createQueueBoard(request, { servicePoints: 1 });
  const first = await addBoardToken(request, board);
  const second = await addBoardToken(request, board);
  const third = await addBoardToken(request, board);
  const waiting = queueColumn(page, "Waiting");

  await test.step("The board shows the wait of each patient and of a new token", async () => {
    await page.goto(board.path());
    await expect(tokenCard(waiting, first.patientName)).toContainText(
      "Expected wait: Next",
    );
    await expect(tokenCard(waiting, second.patientName)).toContainText(
      "Expected wait: About 5 min",
    );
    await expect(tokenCard(waiting, third.patientName)).toContainText(
      "Expected wait: About 10 min",
    );
    await expect(waiting).toContainText("Wait for a new token:15 min");
  });

  await test.step("The token slip shows the position and the wait", async () => {
    await openPatientHome(page, board.facilityId, third.patientId);
    const slip = patientTokenCard(page, third.number);
    await slip.getByText(third.number, { exact: true }).click();
    await expect(slip).toContainText("About 10 min");
    await expect(slip).toContainText("Position 3");
  });

  await test.step("Cancelling a token ahead lowers the waits", async () => {
    await updateToken(request, second.token, {
      status: "CANCELLED",
      facilityId: board.facilityId,
    });
    await page.goto(board.path());
    await expect(tokenCard(waiting, third.patientName)).toContainText(
      "Expected wait: About 5 min",
    );
  });
});
