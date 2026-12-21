import { expect, test, type Page } from "@playwright/test";

import { FACILITY_TIME_ZONE, readPatient } from "tests/helper/appointments";
import { appliedPatientChip } from "tests/helper/patientSearch";
import {
  addBoardToken,
  createQueueBoard,
  createWalkInToken,
  expectTokenLabel,
  queueColumn,
  servicePointSection,
  tokenCard,
  tokenNumber,
  updateToken,
} from "tests/helper/queueBoard";
import { getFacilityId } from "tests/support/facilityId";

// Narrowing the queue board's Waiting column to one patient, by a part of
// the name or by picking the patient in the patient filter, as Staff.
test.use({
  storageState: "tests/.auth/staff.json",
  timezoneId: FACILITY_TIME_ZONE,
});

const nameSearch = (page: Page) =>
  page.getByPlaceholder("Search by patient name").filter({ visible: true });

const patientFilter = (page: Page) =>
  page.getByRole("combobox", { name: "Search patients", exact: true });

test("filters the waiting tokens by patient name or by a patient picked by phone", async ({
  page,
  request,
}) => {
  // A board in the shared facility, where the staff user works.
  const board = await createQueueBoard(request, {
    facilityId: getFacilityId(),
  });
  const [roomOne] = board.servicePoints;
  const target = await addBoardToken(request, board, {
    namePrefix: "Queue filter target",
  });
  const second = await createWalkInToken(request, board.resource, {
    facilityId: board.facilityId,
    categoryId: board.categories[1].id,
    patientId: target.patientId,
  });
  const others = [
    await addBoardToken(request, board, { namePrefix: "Queue filter other" }),
    await addBoardToken(request, board, { namePrefix: "Queue filter other" }),
  ];
  const served = await addBoardToken(request, board, {
    namePrefix: "Queue filter served",
  });
  await updateToken(request, served.token, {
    status: "IN_PROGRESS",
    subQueueId: roomOne.id,
    facilityId: board.facilityId,
  });
  const { phone_number: phone } = await readPatient(request, target.patientId);
  // The random part of the name: unique to this patient.
  const namePart = target.patientName.split(" ").pop()!.slice(0, 8);

  await page.goto(board.path());
  const waiting = queueColumn(page, "Waiting");
  const targetCards = tokenCard(waiting, target.patientName);
  const expectEveryone = async () => {
    await expect(targetCards).toHaveCount(2);
    for (const other of others) {
      await expectTokenLabel(
        tokenCard(waiting, other.patientName),
        "Waiting",
        other.number,
      );
    }
  };
  const expectOnlyTarget = async () => {
    await expect(targetCards).toHaveCount(2);
    await expect(targetCards.filter({ hasText: target.number })).toBeVisible();
    await expect(
      targetCards.filter({ hasText: tokenNumber(second) }),
    ).toBeVisible();
    for (const other of others) {
      await expect(tokenCard(waiting, other.patientName)).toHaveCount(0);
    }
    // The service point sections are not filtered.
    await expectTokenLabel(
      tokenCard(servicePointSection(page, roomOne.name), served.patientName),
      "Serving",
      served.number,
    );
  };

  await test.step("Everyone waits before filtering", async () => {
    await expectEveryone();
  });

  await test.step("Part of the patient's name keeps only their tokens in Waiting", async () => {
    await nameSearch(page).fill(namePart);
    await expect(page).toHaveURL(
      (url) => url.searchParams.get("search") === namePart,
    );
    await expectOnlyTarget();
  });

  await test.step("Clearing the search shows everyone again", async () => {
    await nameSearch(page).fill("");
    await expect(page).toHaveURL((url) => !url.searchParams.get("search"));
    await expectEveryone();
  });

  await test.step("Picking the patient by phone number does the same", async () => {
    await patientFilter(page).pressSequentially(phone.slice(3), { delay: 50 });
    await page
      .getByRole("option")
      .filter({ hasText: target.patientName })
      .click();
    // A partial record asks for the year of birth first.
    const year = page.getByRole("textbox", { name: /year of birth/i });
    await expect(year.or(appliedPatientChip(page))).toBeVisible();
    if (await year.isVisible()) {
      await year.fill("1990");
      await page.getByRole("button", { name: "Verify" }).click();
    }
    await expect(page).toHaveURL(
      (url) => url.searchParams.get("patient") === target.patientId,
    );
    await expect(appliedPatientChip(page)).toContainText(target.patientName);
    await expectOnlyTarget();
  });

  await test.step("Removing the patient shows everyone again", async () => {
    await appliedPatientChip(page)
      .getByRole("button", { name: "Remove patient", exact: true })
      .click();
    await expect(page).toHaveURL((url) => !url.searchParams.has("patient"));
    await expect(appliedPatientChip(page)).toHaveCount(0);
    await expectEveryone();
  });
});
