import { expect, test } from "@playwright/test";
import { format, parseISO } from "date-fns";

import {
  createAppointmentEncounter,
  createPractitioner,
  FACILITY_TIME_ZONE,
  facilityDay,
} from "tests/helper/appointments";
import { createTestPatient } from "tests/helper/patient";
import {
  addBoardToken,
  boardTab,
  chooseTokenAction,
  createQueueBoard,
  createWalkInToken,
  expectTabCount,
  expectTokenLabel,
  finishedRow,
  queueColumn,
  readTokenNow,
  serveNext,
  servicePointSection,
  servicePointsSelector,
  setSectionCategory,
  tokenCard,
  tokenNumber,
  updateToken,
} from "tests/helper/queueBoard";
import {
  bookAppointment,
  createSchedule,
  createServicePoint,
  ensureTokenCategory,
  generateToken,
  getSlots,
  type SchedulableResource,
} from "tests/helper/scheduling";
import { expectToast } from "tests/helper/ui";

// Serving patients from a token queue (flows/scheduling/token/
// manage-token-queue.mdx) on the real backend. Each test gets a board of its
// own: a new healthcare service with two service points, two new token
// categories and today's queue.
test.use({
  storageState: "tests/.auth/user.json",
  timezoneId: FACILITY_TIME_ZONE,
});

test.describe("Queue board", () => {
  test("shows the queue, its waiting tokens and a section for each service point", async ({
    page,
    request,
  }) => {
    const board = await createQueueBoard(request);
    const first = await addBoardToken(request, board);
    const second = await addBoardToken(request, board, { category: 1 });
    const [roomOne, roomTwo] = board.servicePoints;

    await page.goto(board.path());

    await test.step("The header names the resource, queue, date and Primary", async () => {
      await expect(
        page.getByText(`${board.service.name}'s Queue`, { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText(
          `${board.queue.name} - ${format(parseISO(board.queue.date), "dd MMM yyyy")}`,
          { exact: true },
        ),
      ).toBeVisible();
      await expect(page.getByText("Primary", { exact: true })).toBeVisible();
      await expectTabCount(page, "Ongoing", 2);
      await expectTabCount(page, "Finished", 0);
    });

    await test.step("Waiting lists each token with its name, number and label", async () => {
      const waiting = queueColumn(page, "Waiting");
      for (const { patientName, number } of [first, second]) {
        const card = tokenCard(waiting, patientName);
        await expectTokenLabel(card, "Waiting", number);
        await expect(
          card.getByRole("button", { name: /^Encounter/ }),
        ).toBeVisible();
      }
    });

    await test.step("Each service point has a section with Category All and nobody served", async () => {
      await expect(servicePointsSelector(page)).toContainText(roomOne.name);
      await expect(servicePointsSelector(page)).toContainText(roomTwo.name);
      for (const room of [roomOne, roomTwo]) {
        const section = servicePointSection(page, room.name);
        await expect(section.getByText("Category: All")).toBeVisible();
        await expect(
          section.getByText("Now Serving", { exact: true }),
        ).toBeVisible();
        await expect(
          section.getByText("No patient is being served", { exact: true }),
        ).toBeVisible();
        await expect(
          section.getByRole("button", { name: "Serve Next Patient" }),
        ).toBeVisible();
      }
    });

    await test.step("Awaiting Re-Call is not available with nobody waiting for re-call", async () => {
      await expect(
        page.getByRole("button", { name: "Awaiting Re-Call", exact: true }),
      ).toBeDisabled();
    });
  });

  test("serves the earliest created waiting token, not the lowest number, and completes it", async ({
    page,
    request,
  }) => {
    const board = await createQueueBoard(request);
    const [roomOne] = board.servicePoints;
    // A cancelled token takes number 001 of the first category, so the first
    // waiting token (created before the other) has the higher number.
    const cancelled = await addBoardToken(request, board);
    await updateToken(request, cancelled.token, {
      status: "CANCELLED",
      facilityId: board.facilityId,
    });
    const earliest = await addBoardToken(request, board);
    const lowerNumber = await addBoardToken(request, board, { category: 1 });
    expect(earliest.token.number).toBe(2);
    expect(lowerNumber.token.number).toBe(1);

    await page.goto(board.path());
    const waiting = queueColumn(page, "Waiting");
    const section = servicePointSection(page, roomOne.name);
    await expectTokenLabel(
      tokenCard(waiting, earliest.patientName),
      "Waiting",
      earliest.number,
    );

    await test.step("Serve Next Patient takes the token created first", async () => {
      await section.getByRole("button", { name: "Serve Next Patient" }).click();
      await expectTokenLabel(
        tokenCard(section, earliest.patientName),
        "Serving",
        earliest.number,
      );
      await expect(tokenCard(waiting, earliest.patientName)).toHaveCount(0);
      await expectTokenLabel(
        tokenCard(waiting, lowerNumber.patientName),
        "Waiting",
        lowerNumber.number,
      );
      await expect(
        section.getByText("No patient is being served", { exact: true }),
      ).toHaveCount(0);
      expect(
        await readTokenNow(request, earliest.token, board.facilityId),
      ).toMatchObject({
        status: "IN_PROGRESS",
        sub_queue: { id: roomOne.id },
      });
    });

    await test.step("Mark as Complete finishes the token", async () => {
      await chooseTokenAction(
        page,
        tokenCard(section, earliest.patientName),
        "Mark as Complete",
      );
      await expectToast(page, "Token has been completed");
      await expect(tokenCard(page, earliest.patientName)).toHaveCount(0);
      await expect(
        section.getByText("No patient is being served", { exact: true }),
      ).toBeVisible();
      await expectTabCount(page, "Ongoing", 1);
      await expectTabCount(page, "Finished", 2);
    });

    await test.step("The Finished tab lists it as Fulfilled at its service point", async () => {
      await boardTab(page, "Finished").click();
      await expect(page).toHaveURL(/\/completed(\?|$)/);
      const headers = page.getByRole("columnheader");
      await expect(headers).toHaveText([
        "Token Number",
        "Patient Name",
        "Encounter",
        "Service Points",
        "Status",
        "Actions",
      ]);
      const done = finishedRow(page, earliest.number);
      await expect(done.getByRole("cell")).toHaveText([
        earliest.number,
        earliest.patientName,
        "Encounter",
        roomOne.name,
        "Fulfilled",
        "",
      ]);
      await expect(finishedRow(page, cancelled.number)).toContainText(
        "Cancelled",
      );
      await expect(finishedRow(page, lowerNumber.number)).toHaveCount(0);
      await page.reload();
      await expect(done).toContainText("Fulfilled");
    });
  });

  test("Serve Next Patient with nobody waiting shows No tokens found", async ({
    page,
    request,
  }) => {
    const board = await createQueueBoard(request);
    const [roomOne] = board.servicePoints;

    await page.goto(board.path());
    await expect(
      queueColumn(page, "Waiting").getByText(
        "No patient is waiting in this queue",
        { exact: true },
      ),
    ).toBeVisible();
    const section = servicePointSection(page, roomOne.name);
    await section.getByRole("button", { name: "Serve Next Patient" }).click();
    await expectToast(page, "No tokens found");
    await expect(
      section.getByText("No patient is being served", { exact: true }),
    ).toBeVisible();

    await test.step("The Finished tab is empty", async () => {
      await boardTab(page, "Finished").click();
      await expect(
        page.getByText("No tokens finished", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText("No tokens have been finished", { exact: true }),
      ).toBeVisible();
    });
  });

  test("a service point's category limits Serve Next Patient to that category", async ({
    page,
    request,
  }) => {
    const board = await createQueueBoard(request);
    const [roomOne, roomTwo] = board.servicePoints;
    const [, secondCategory] = board.categories;
    const firstCategoryToken = await addBoardToken(request, board);
    const secondCategoryToken = await addBoardToken(request, board, {
      category: 1,
    });

    await page.goto(board.path());
    const section = servicePointSection(page, roomOne.name);
    await expect(section.getByText("Category: All")).toBeVisible();

    await test.step("Set Category shows the category in the section", async () => {
      await setSectionCategory(page, roomOne.name, secondCategory.name);
      await expect(
        section.getByText(`Category: ${secondCategory.name}`),
      ).toBeVisible();
      await expect(
        servicePointSection(page, roomTwo.name).getByText("Category: All"),
      ).toBeVisible();
    });

    await test.step("Serve Next Patient skips the earlier token of the other category", async () => {
      await serveNext(page, roomOne.name);
      await expectTokenLabel(
        tokenCard(section, secondCategoryToken.patientName),
        "Serving",
        secondCategoryToken.number,
      );
      await expectTokenLabel(
        tokenCard(queueColumn(page, "Waiting"), firstCategoryToken.patientName),
        "Waiting",
        firstCategoryToken.number,
      );
    });

    await test.step("With nobody of that category left, it refuses", async () => {
      await serveNext(page, roomOne.name);
      await expectToast(page, "No tokens found");
      await expect(
        tokenCard(queueColumn(page, "Waiting"), firstCategoryToken.patientName),
      ).toBeVisible();
    });

    await test.step("The category stays after a reload", async () => {
      await page.reload();
      await expect(
        servicePointSection(page, roomOne.name).getByText(
          `Category: ${secondCategory.name}`,
        ),
      ).toBeVisible();
    });
  });

  test("marks a called token as now serving", async ({ page, request }) => {
    const board = await createQueueBoard(request);
    const [roomOne] = board.servicePoints;
    const called = await addBoardToken(request, board);

    await page.goto(board.path());
    const waiting = queueColumn(page, "Waiting");
    const section = servicePointSection(page, roomOne.name);

    await chooseTokenAction(
      page,
      tokenCard(waiting, called.patientName),
      `Call to ${roomOne.name}`,
    );
    await expectTokenLabel(
      tokenCard(section, called.patientName),
      "Call Next",
      called.number,
    );
    // A called token is not served yet.
    await expect(
      section.getByText("No patient is being served", { exact: true }),
    ).toBeVisible();
    await expect(
      waiting.getByText("No patient is waiting in this queue", {
        exact: true,
      }),
    ).toBeVisible();

    await chooseTokenAction(
      page,
      tokenCard(section, called.patientName),
      "Mark as Now Serving",
    );
    await expectTokenLabel(
      tokenCard(section, called.patientName),
      "Serving",
      called.number,
    );
    await expect(
      section.getByText("No patient is being served", { exact: true }),
    ).toHaveCount(0);
    await page.reload();
    await expectTokenLabel(
      tokenCard(servicePointSection(page, roomOne.name), called.patientName),
      "Serving",
      called.number,
    );
  });

  test("with no service point chosen, the board shows no section and no Serve Next Patient", async ({
    page,
    request,
  }) => {
    const board = await createQueueBoard(request);
    const [roomOne, roomTwo] = board.servicePoints;
    const waitingToken = await addBoardToken(request, board);

    await page.goto(board.path());
    await expect(servicePointSection(page, roomTwo.name)).toBeVisible();

    await servicePointsSelector(page).click();
    await expect(page.getByRole("menuitemcheckbox")).toHaveCount(2);
    for (const room of [roomOne, roomTwo]) {
      const option = page.getByRole("menuitemcheckbox", { name: room.name });
      await expect(option).toBeChecked();
      await option.click();
      await expect(option).not.toBeChecked();
    }
    await page.getByRole("button", { name: "Done", exact: true }).click();

    await expect(servicePointsSelector(page)).toHaveText(
      "Assign Service points",
    );
    const servingColumn = queueColumn(page, "Called + Now Serving");
    for (const room of [roomOne, roomTwo]) {
      await expect(
        servingColumn.getByText(room.name, { exact: true }),
      ).toHaveCount(0);
    }
    await expect(
      page.getByRole("button", { name: "Serve Next Patient" }),
    ).toHaveCount(0);
    await expect(
      tokenCard(queueColumn(page, "Waiting"), waitingToken.patientName),
    ).toBeVisible();

    await test.step("The choice stays in this browser after a reload", async () => {
      await page.reload();
      await expect(servicePointsSelector(page)).toHaveText(
        "Assign Service points",
      );
      await expect(
        page.getByRole("button", { name: "Serve Next Patient" }),
      ).toHaveCount(0);
    });
  });

  test("Encounter serves a walk-in token at the chosen service point and opens Patient Home", async ({
    page,
    request,
  }) => {
    const board = await createQueueBoard(request);
    const [roomOne, roomTwo] = board.servicePoints;
    const walkIn = await addBoardToken(request, board);

    await page.goto(board.path());
    const card = tokenCard(queueColumn(page, "Waiting"), walkIn.patientName);
    await expectTokenLabel(card, "Waiting", walkIn.number);

    // With more than one service point, Encounter asks where to serve.
    await card.getByRole("button", { name: /^Encounter/ }).click();
    const menu = page.getByRole("menu");
    await expect(
      menu.getByText("Service Points", { exact: true }),
    ).toBeVisible();
    await expect(menu.getByRole("menuitem")).toHaveCount(2);
    await expect(
      menu.getByRole("menuitem", { name: roomOne.name }),
    ).toBeVisible();
    await menu.getByRole("menuitem", { name: roomTwo.name }).click();

    // A token without appointment or encounter opens Patient Home, with the
    // encounter form, not the patient page.
    await expect(page).toHaveURL(/\/patients\/home\?/);
    const url = new URL(page.url());
    expect(url.searchParams.get("flow")).toBe("queue");
    expect(url.searchParams.get("partial_id")).toBe(
      walkIn.patientId.slice(0, 5),
    );
    await expect(
      page
        .getByRole("dialog", { name: "Initiate Patient Encounter" })
        .getByText(walkIn.patientName, { exact: true }),
    ).toBeVisible();
    expect(
      await readTokenNow(request, walkIn.token, board.facilityId),
    ).toMatchObject({ status: "IN_PROGRESS", sub_queue: { id: roomTwo.id } });

    await page.goto(board.path());
    await expectTokenLabel(
      tokenCard(servicePointSection(page, roomTwo.name), walkIn.patientName),
      "Serving",
      walkIn.number,
    );
  });
});

// The encounter's appointment bar offers Serve Next Patient once the
// appointment's token is done. The v3.1 docs do not describe it.
test.describe("Serve Next Patient from an encounter", () => {
  test("serves the next waiting token at the service point of the finished token", async ({
    page,
    request,
  }) => {
    const practitioner = await createPractitioner();
    const resource: SchedulableResource = {
      resourceType: "practitioner",
      resourceId: practitioner.id,
    };
    // A session from now to an hour later (or midnight): the token must be
    // in today's queue, and the backend books no past slot.
    const [hour, minute] = new Intl.DateTimeFormat("en-GB", {
      timeZone: FACILITY_TIME_ZONE,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .format(new Date())
      .split(":")
      .map(Number);
    const startMinutes = hour * 60 + minute - (minute % 5);
    const endMinutes = Math.min(startMinutes + 60, 23 * 60 + 59);
    const time = (minutes: number) =>
      `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
    const schedule = await createSchedule(request, {
      resourceId: practitioner.id,
      day: facilityDay(),
      start: time(startMinutes),
      end: time(endMinutes),
      slotMinutes: 5,
    });
    // The latest slot, so that it does not end while the test runs.
    const slot = (
      await getSlots(request, resource, schedule.day, {
        scheduleId: schedule.id,
      })
    ).at(-1);
    test.skip(!slot, "No slot of today is left in the facility's time zone");

    const category = await ensureTokenCategory(request, "practitioner");
    const servicePoint = await createServicePoint(request, resource);
    const servedPatient = await createTestPatient("Served patient");
    const appointment = await bookAppointment(request, slot!.id, servedPatient);
    const served = await generateToken(request, appointment.id, category.id);
    expect(served.queue.date).toBe(facilityDay());
    await updateToken(request, served, {
      status: "FULFILLED",
      subQueueId: servicePoint.id,
    });
    const encounterId = await createAppointmentEncounter(request, {
      facilityId: schedule.facilityId,
      patientId: servedPatient,
      appointmentId: appointment.id,
    });
    const next = await createWalkInToken(request, resource, {
      categoryId: category.id,
      patientId: await createTestPatient("Next patient"),
    });
    expect(next.queue.id).toBe(served.queue.id);

    await page.goto(
      `/facility/${schedule.facilityId}/patient/${servedPatient}/encounter/${encounterId}/updates`,
    );
    const bar = page.locator('[data-cy="encounter-appointment-bar"]');
    const serveNextButton = bar.getByRole("button", {
      name: /^Serve Next Patient/,
    });
    await expect(serveNextButton).toHaveText(/Serve Next Patient\s*1 waiting/);

    await serveNextButton.click();
    await expectToast(
      page,
      `Now serving ${tokenNumber(next)} at ${servicePoint.name}`,
    );
    // A walk-in token opens Patient Home with the encounter form.
    await expect(page).toHaveURL(/\/patients\/home\?.*flow=queue/);
    await expect(
      page
        .getByRole("dialog", { name: "Initiate Patient Encounter" })
        .getByText(next.patient!.name, { exact: true }),
    ).toBeVisible();
    expect(
      await readTokenNow(request, next, schedule.facilityId),
    ).toMatchObject({
      status: "IN_PROGRESS",
      sub_queue: { id: servicePoint.id },
    });
  });
});
