import { faker } from "@faker-js/faker";
import { expect, test, type APIRequestContext } from "@playwright/test";

import {
  FACILITY_TIME_ZONE,
  IN_WINDOW_SESSION,
  actionsButton,
  appointmentStatus,
  checkInButton,
  createPractitioner,
  facilityDay,
  noteCard,
  openActionsMenu,
  quickAction,
  readAppointment,
  readToken,
  replaceEditorText,
  setScheduleCharge,
  slotAllocated,
} from "tests/helper/appointments";
import { createChargeItemDefinition } from "tests/helper/billing";
import { createTestPatient } from "tests/helper/patient";
import { createRoleUser, newSignedInPage } from "tests/helper/roleUser";
import {
  bookAppointment,
  createSchedule,
  ensureTokenCategory,
  generateToken,
  getSlots,
  setAppointmentStatus,
  type CreateScheduleOptions,
} from "tests/helper/scheduling";
import { expectToast } from "tests/helper/ui";

/**
 * Appointment Details: check in, mark as fulfilled, mark as no-show, cancel
 * and mark as entered in error, and what each leaves on the page.
 * Docs: flows/scheduling/appointment/check-in-patient.mdx,
 * mark-appointment-fulfilled.mdx, mark-appointment-no-show.mdx,
 * cancel-appointment.mdx.
 */

test.use({
  storageState: "tests/.auth/user.json",
  timezoneId: FACILITY_TIME_ZONE,
});

/**
 * A booked appointment of a new practitioner and patient. By default its
 * slot starts within a day from now, when every status action is offered.
 * With `charge`, the schedule charges for each booking.
 */
async function bookedAppointment(
  request: APIRequestContext,
  {
    note = "",
    withToken = false,
    charge = false,
    ...options
  }: CreateScheduleOptions & {
    note?: string;
    withToken?: boolean;
    charge?: boolean;
  } = {},
) {
  const practitioner = await createPractitioner();
  const schedule = await createSchedule(request, {
    resourceId: practitioner.id,
    day: IN_WINDOW_SESSION.day(),
    start: IN_WINDOW_SESSION.start,
    end: IN_WINDOW_SESSION.end,
    ...options,
  });
  const chargeDefinition = charge
    ? await createChargeItemDefinition(schedule.facilityId, {
        title: `Consultation charge ${faker.string.alphanumeric(8)}`,
      })
    : undefined;
  if (chargeDefinition) {
    await setScheduleCharge(request, schedule, chargeDefinition.slug);
  }
  const [slot] = await getSlots(request, schedule, schedule.day, {
    scheduleId: schedule.id,
  });
  const patientId = await createTestPatient("Appointment lifecycle");
  const appointment = await bookAppointment(request, slot.id, patientId, {
    facilityId: schedule.facilityId,
    note,
  });
  const facilityId = schedule.facilityId;
  const token = withToken
    ? await generateToken(
        request,
        appointment.id,
        (await ensureTokenCategory(request, "practitioner")).id,
      )
    : undefined;
  return {
    facilityId,
    patientId,
    appointment,
    token,
    chargeDefinition,
    path: `/facility/${facilityId}/patient/${patientId}/appointments/${appointment.id}`,
    read: () => readAppointment(request, facilityId, appointment.id),
    allocated: () => slotAllocated(request, schedule, slot.id),
  };
}

test.describe("Check in", () => {
  test.use({ storageState: "tests/.auth/staff.json" });

  test("staff check in a booked appointment with the C shortcut", async ({
    page,
    request,
  }) => {
    const fixture = await bookedAppointment(request);

    await test.step("Open the booked appointment", async () => {
      await page.goto(fixture.path);
      await expect(appointmentStatus(page)).toHaveText("Booked");
      await expect(checkInButton(page)).toBeEnabled();
    });

    await test.step("Check in with the C shortcut", async () => {
      await page.keyboard.press("c");

      await expect(appointmentStatus(page)).toHaveText("Checked-In");
      await expect(checkInButton(page)).toHaveCount(0);
      // Checked-In is not final: the actions and the consultation remain.
      await expect(actionsButton(page)).toBeVisible();
      await expect(quickAction(page, "Start Consultation")).toBeVisible();
    });

    await test.step("The check-in is saved and keeps the slot", async () => {
      await page.reload();
      await expect(appointmentStatus(page)).toHaveText("Checked-In");
      await expect(checkInButton(page)).toHaveCount(0);
      expect((await fixture.read()).status).toBe("checked_in");
      // Checking in keeps the patient's place in the slot.
      expect(await fixture.allocated()).toBe(1);
    });
  });
});

test("check-in, fulfilled and no-show wait until a day before the slot", async ({
  page,
  request,
}) => {
  const fixture = await bookedAppointment(request, {
    day: facilityDay(3),
    start: "10:00",
    end: "10:15",
  });

  await test.step("Open the booked appointment", async () => {
    await page.goto(fixture.path);
    await expect(appointmentStatus(page)).toHaveText("Booked");
  });

  await test.step("Check-in, fulfilled and no-show are disabled", async () => {
    await expect(checkInButton(page)).toBeDisabled();
    const menu = await openActionsMenu(page);
    await expect(
      menu.getByRole("menuitem", { name: "Mark as Fulfilled", exact: true }),
    ).toBeDisabled();
    await expect(
      menu.getByRole("menuitem", { name: "Mark as no-show", exact: true }),
    ).toBeDisabled();
    await page.keyboard.press("Escape");
  });

  await test.step("Only a planned encounter can be created", async () => {
    // The consultation can only start from a day before the slot; a planned
    // encounter can be created any time.
    await expect(quickAction(page, "Start Consultation")).toHaveCount(0);
    await expect(quickAction(page, "Create Planned Encounter")).toBeVisible();
  });
});

test.describe("Mark as fulfilled", () => {
  test.use({ storageState: "tests/.auth/nurse.json" });

  test("a nurse marks the appointment fulfilled without a dialog, and it ends", async ({
    page,
    request,
  }) => {
    const fixture = await bookedAppointment(request);

    await test.step("Open the booked appointment", async () => {
      await page.goto(fixture.path);
      await expect(appointmentStatus(page)).toHaveText("Booked");
    });

    await test.step("Mark it fulfilled from the actions menu", async () => {
      const menu = await openActionsMenu(page);
      await menu
        .getByRole("menuitem", { name: "Mark as Fulfilled", exact: true })
        .click();
    });

    await test.step("The appointment ends without a dialog", async () => {
      await expect(appointmentStatus(page)).toHaveText("Fulfilled");
      await expect(page.getByRole("alertdialog")).toHaveCount(0);
      // Fulfilled is final.
      await expect(actionsButton(page)).toHaveCount(0);
      await expect(checkInButton(page)).toHaveCount(0);
      await expect(quickAction(page, "Start Consultation")).toHaveCount(0);
      await expect(quickAction(page, "Create Planned Encounter")).toHaveCount(
        0,
      );
      await expect(
        page.getByRole("link", { name: /Print Appointment$/ }),
      ).toBeVisible();
    });

    await test.step("The fulfilled status is saved and keeps the slot", async () => {
      await page.reload();
      await expect(appointmentStatus(page)).toHaveText("Fulfilled");
      await expect(actionsButton(page)).toHaveCount(0);
      expect((await fixture.read()).status).toBe("fulfilled");
      // A fulfilled appointment keeps its place in the slot.
      expect(await fixture.allocated()).toBe(1);
    });
  });
});

test("marking as no-show needs a note, saves it and ends the appointment", async ({
  page,
  request,
}) => {
  const currentNote = `Asked for a morning visit ${faker.string.alphanumeric(6)}`;
  const noShowNote = `Did not arrive ${faker.string.alphanumeric(6)}`;
  const fixture = await bookedAppointment(request, { note: currentNote });
  await page.goto(fixture.path);
  await expect(appointmentStatus(page)).toHaveText("Booked");

  const menu = await openActionsMenu(page);
  await menu
    .getByRole("menuitem", { name: "Mark as no-show", exact: true })
    .click();
  const dialog = page.getByRole("alertdialog", { name: "Mark as no-show" });
  const note = dialog.getByRole("textbox", { name: "Note" });
  const confirm = dialog.getByRole("button", { name: "Confirm", exact: true });

  await test.step("The note starts with the current note and is required", async () => {
    await expect(note).toHaveText(currentNote);
    await expect(dialog.getByRole("alert")).toContainText(
      "This action cannot be undone. The appointment will be marked No-Show and the patient will be notified.",
    );
    await replaceEditorText(note, "");
    await expect(confirm).toBeDisabled();
    await replaceEditorText(note, noShowNote);
    await expect(confirm).toBeEnabled();
  });

  await confirm.click();

  await expect(dialog).toBeHidden();
  await expect(appointmentStatus(page)).toHaveText("No-show");
  await expect(noteCard(page)).toContainText(noShowNote);
  await expect(noteCard(page)).not.toContainText(currentNote);
  await expect(actionsButton(page)).toHaveCount(0);
  await expect(checkInButton(page)).toHaveCount(0);

  await page.reload();
  await expect(appointmentStatus(page)).toHaveText("No-show");
  const saved = await fixture.read();
  expect(saved.status).toBe("noshow");
  expect(saved.note).toContain(noShowNote);
  // A no-show keeps its place in the slot; only cancelling frees it.
  expect(await fixture.allocated()).toBe(1);
});

test("cancelling needs a note, frees the slot, aborts the charge and keeps the token", async ({
  page,
  request,
}) => {
  const cancelNote = `Patient asked to cancel ${faker.string.alphanumeric(6)}`;
  const fixture = await bookedAppointment(request, {
    withToken: true,
    charge: true,
  });
  await page.goto(fixture.path);
  await expect(appointmentStatus(page)).toHaveText("Booked");
  await expect(noteCard(page)).toContainText("No note provided");
  // The booking's charge item can be invoiced.
  await expect(page.getByText(fixture.chargeDefinition!.title)).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Create Invoice/ }),
  ).toBeVisible();
  expect((await fixture.read()).charge_item?.status).toBe("billable");

  const menu = await openActionsMenu(page);
  await menu
    .getByRole("menuitem", { name: "Cancel Appointment", exact: true })
    .click();
  const dialog = page.getByRole("alertdialog", { name: "Cancel Appointment" });
  const confirm = dialog.getByRole("button", { name: "Confirm", exact: true });

  await test.step("Confirm waits for a note", async () => {
    await expect(dialog.getByRole("alert")).toContainText(
      "This action cannot be undone. The appointment will be cancelled and the patient will be notified.",
    );
    await expect(confirm).toBeDisabled();
    await replaceEditorText(
      dialog.getByRole("textbox", { name: "Note" }),
      cancelNote,
    );
    await expect(confirm).toBeEnabled();
  });

  await confirm.click();

  await expectToast(page, "Appointment has been cancelled!");
  await expect(appointmentStatus(page)).toHaveText("Cancelled");
  await expect(noteCard(page)).toContainText(cancelNote);
  await expect(actionsButton(page)).toHaveCount(0);
  await expect(checkInButton(page)).toHaveCount(0);
  await expect(quickAction(page, "Start Consultation")).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: /Print Appointment$/ }),
  ).toHaveCount(0);

  await test.step("The token stays in its queue", async () => {
    await expect(
      page.getByText("Appointment Cancelled", { exact: true }),
    ).toBeVisible();
    // An active token has no status badge and can still be cancelled.
    await expect(
      page.getByRole("status", { name: "Token status", exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Token actions", exact: true }),
    ).toBeVisible();
    expect(
      (await readToken(request, fixture.token!, fixture.facilityId)).status,
    ).toBe("CREATED");
  });

  await test.step("The charge item is aborted", async () => {
    expect((await fixture.read()).charge_item?.status).toBe("aborted");
    // The page shows it after a reload; see the fixme test below.
    await page.reload();
    await expect(appointmentStatus(page)).toHaveText("Cancelled");
    await expect(page.getByText(fixture.chargeDefinition!.title)).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Create Invoice/ }),
    ).toHaveCount(0);
  });

  const saved = await fixture.read();
  expect(saved.status).toBe("cancelled");
  expect(saved.note).toContain(cancelNote);
  // Cancelling frees the place in the slot.
  expect(await fixture.allocated()).toBe(0);
});

// Expected: once the appointment is cancelled, its aborted charge item can no
// longer be invoiced, so Create Invoice goes away. Actual: the button stays
// until the page is reloaded, because cancelling refreshes only the
// appointment, not its charge items (src/pages/Appointments/AppointmentDetail.tsx:850-855).
test.fixme("cancelling refreshes the charge items without a reload", async ({
  page,
  request,
}) => {
  const fixture = await bookedAppointment(request, { charge: true });
  await page.goto(fixture.path);
  await expect(
    page.getByRole("button", { name: /Create Invoice/ }),
  ).toBeVisible();
  const menu = await openActionsMenu(page);
  await menu
    .getByRole("menuitem", { name: "Cancel Appointment", exact: true })
    .click();
  const dialog = page.getByRole("alertdialog", { name: "Cancel Appointment" });
  await replaceEditorText(
    dialog.getByRole("textbox", { name: "Note" }),
    "Cancelled with a charge",
  );
  await dialog.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(appointmentStatus(page)).toHaveText("Cancelled");
  await expect(
    page.getByRole("button", { name: /Create Invoice/ }),
  ).toHaveCount(0);
});

test("marking as entered in error asks for no note and ends the appointment", async ({
  page,
  request,
}) => {
  const currentNote = `Booked twice by mistake ${faker.string.alphanumeric(6)}`;
  const fixture = await bookedAppointment(request, { note: currentNote });

  await test.step("Open the booked appointment", async () => {
    await page.goto(fixture.path);
    await expect(appointmentStatus(page)).toHaveText("Booked");
  });

  await test.step("Confirm Mark as entered in error without a note", async () => {
    const menu = await openActionsMenu(page);
    await menu
      .getByRole("menuitem", { name: "Mark as entered in error", exact: true })
      .click();
    const dialog = page.getByRole("alertdialog", {
      name: "Mark as entered in error",
    });
    await expect(dialog.getByRole("alert")).toContainText(
      "This action cannot be undone. The appointment will be marked as entered in error and removed from the system.",
    );
    await expect(dialog.getByRole("textbox")).toHaveCount(0);

    await dialog.getByRole("button", { name: "Confirm", exact: true }).click();
  });

  await test.step("The appointment ends and keeps its note", async () => {
    await expectToast(page, "Appointment has been cancelled!");
    await expect(appointmentStatus(page)).toHaveText("Entered in Error");
    await expect(noteCard(page)).toContainText(currentNote);
    await expect(actionsButton(page)).toHaveCount(0);
    await expect(checkInButton(page)).toHaveCount(0);
  });

  await test.step("The status is saved and the slot is freed", async () => {
    await page.reload();
    await expect(appointmentStatus(page)).toHaveText("Entered in Error");
    expect((await fixture.read()).status).toBe("entered_in_error");
    expect(await fixture.allocated()).toBe(0);
  });
});

test("an in-consultation appointment cannot be cancelled or marked as entered in error", async ({
  page,
  request,
}) => {
  const fixture = await bookedAppointment(request);
  await setAppointmentStatus(
    request,
    fixture.appointment.id,
    "in_consultation",
    {
      facilityId: fixture.facilityId,
    },
  );

  await test.step("Open the in-consultation appointment", async () => {
    await page.goto(fixture.path);
    await expect(appointmentStatus(page)).toHaveText("In-Consultation");
    await expect(checkInButton(page)).toHaveCount(0);
  });

  const menu =
    await test.step("The actions menu offers no cancel, reschedule or no-show", async () => {
      const actions = await openActionsMenu(page);
      await expect(
        actions.getByRole("menuitem", {
          name: "Mark as Fulfilled",
          exact: true,
        }),
      ).toBeEnabled();
      for (const absent of [
        "Cancel Appointment",
        "Reschedule",
        "Mark as no-show",
      ]) {
        await expect(
          actions.getByRole("menuitem", { name: absent, exact: true }),
        ).toHaveCount(0);
      }
      return actions;
    });

  await test.step("Care refuses Mark as entered in error", async () => {
    // Mark as entered in error is still offered, but Care refuses it.
    await menu
      .getByRole("menuitem", { name: "Mark as entered in error", exact: true })
      .click();
    await page
      .getByRole("alertdialog", { name: "Mark as entered in error" })
      .getByRole("button", { name: "Confirm", exact: true })
      .click();
    await expectToast(page, "You cannot cancel an appointment In-Consultation");
  });

  await test.step("The appointment stays in consultation", async () => {
    await page.reload();
    await expect(appointmentStatus(page)).toHaveText("In-Consultation");
    await expect(actionsButton(page)).toBeVisible();
    expect((await fixture.read()).status).toBe("in_consultation");
    expect(await fixture.allocated()).toBe(1);
  });
});

test("an Administrator can open the appointment but gets no status actions", async ({
  browser,
  request,
}) => {
  const fixture = await bookedAppointment(request);
  // Administrator holds Can list bookings but not Can update bookings.
  const administrator = await createRoleUser({ role: "Administrator" });
  const { context, page } = await newSignedInPage(browser, administrator);
  try {
    await test.step("Open the appointment as an Administrator", async () => {
      await page.goto(fixture.path);
      await expect(appointmentStatus(page)).toHaveText("Booked");
    });

    await test.step("Check-in and the actions menu are not offered", async () => {
      await expect(checkInButton(page)).toHaveCount(0);
      await expect(actionsButton(page)).toHaveCount(0);
    });
  } finally {
    await context.close();
  }
});
