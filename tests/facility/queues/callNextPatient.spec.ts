import { faker } from "@faker-js/faker";
import { expect, test, type Page, type Request } from "@playwright/test";

test.use({ storageState: { cookies: [], origins: [] } });

const today = new Date().toLocaleDateString("en-CA");
const facilityId = faker.string.uuid();
const practitionerId = faker.string.uuid();
const queueId = faker.string.uuid();
const organization = {
  id: faker.string.uuid(),
  name: "General Medicine",
  org_type: "dept",
  active: true,
};
const roomOne = { id: faker.string.uuid(), name: "Room 1", status: "active" };
const roomTwo = { id: faker.string.uuid(), name: "Room 2", status: "active" };
const user = {
  id: practitionerId,
  username: "queue-clinician",
  first_name: "Queue",
  last_name: "Clinician",
  is_superuser: true,
  permissions: [],
  facilities: [],
  organizations: [],
  flags: [],
  preferences: {},
};
const category = {
  id: faker.string.uuid(),
  name: "Consultation",
  shorthand: "OP",
  default: true,
  resource_type: "practitioner",
};
const queue = {
  id: queueId,
  name: "Morning",
  date: today,
  is_primary: true,
  system_generated: false,
};

const now = new Date().toISOString();
const audit = {
  created_date: now,
  modified_date: now,
  created_by: user,
  updated_by: user,
};

const makePatient = (name: string) => ({
  ...audit,
  id: faker.string.uuid(),
  name,
  gender: "male",
  year_of_birth: 1990,
  phone_number: "+919999999999",
  instance_tags: [],
  facility_tags: [],
  instance_identifiers: [],
  facility_identifiers: [],
  permissions: [],
});

const makeToken = (
  number: number,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> => ({
  id: faker.string.uuid(),
  number,
  note: "",
  status: "CREATED",
  category,
  queue,
  patient: makePatient(faker.person.fullName()),
  ...overrides,
});

const makeAppointment = (
  patient: ReturnType<typeof makePatient>,
  token: Record<string, unknown> | null,
  schedule: Record<string, unknown> = {},
) => ({
  id: faker.string.uuid(),
  status: "checked_in",
  note: "",
  patient,
  facility: { id: facilityId, name: "Test facility" },
  resource_type: "practitioner",
  resource: user,
  token,
  ...audit,
  booked_on: now,
  booked_by: user,
  tags: [],
  token_slot: {
    id: faker.string.uuid(),
    start_datetime: new Date().toISOString(),
    end_datetime: new Date(Date.now() + 15 * 60_000).toISOString(),
    allocated: 1,
    availability: {
      name: "Morning",
      tokens_per_slot: 10,
      schedule: { id: faker.string.uuid(), name: "Clinic", ...schedule },
    },
  },
});

const makeEncounter = (
  patient: ReturnType<typeof makePatient>,
  appointment: ReturnType<typeof makeAppointment>,
  status: string,
) => ({
  id: faker.string.uuid(),
  patient,
  facility: { id: facilityId, name: "Test facility" },
  status,
  encounter_class: "amb",
  priority: "routine",
  period: { start: new Date().toISOString() },
  tags: [],
  organizations: [organization],
  care_team: [],
  permissions: [],
  status_history: { history: [] },
  encounter_class_history: { history: [] },
  current_location: null,
  location_history: [],
  hospitalization: null,
  external_identifier: null,
  discharge_summary_advice: null,
  ...audit,
  appointment,
});

type Handler = (request: Request, url: URL) => unknown | Promise<unknown>;

/** Serves every API call: `handlers` by "METHOD path", else an empty list. */
async function mockApi(page: Page, handlers: Record<string, Handler>) {
  await page.addInitScript(() =>
    localStorage.setItem("care_access_token", "call-next-test"),
  );
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const handler = handlers[`${request.method()} ${url.pathname}`];
    if (handler) {
      return route.fulfill({ json: await handler(request, url) });
    }
    if (url.pathname === "/api/v1/plug_config/") {
      return route.fulfill({ json: { configs: [] } });
    }
    if (url.pathname.startsWith("/api/v1/users/")) {
      return route.fulfill({ json: user });
    }
    if (url.pathname === `/api/v1/facility/${facilityId}/`) {
      return route.fulfill({
        json: {
          id: facilityId,
          name: "Test facility",
          permissions: [],
          features: [],
        },
      });
    }
    return route.fulfill({ json: { count: 0, results: [] } });
  });
}

const tokenPath = (id = "") =>
  `/api/v1/facility/${facilityId}/token/queue/${queueId}/token/${id ? `${id}/` : ""}`;

/** The token's detail, with its booking and (if any) its encounter. */
const tokenHandler =
  (
    token: Record<string, unknown>,
    { encounterId, bookingId }: { encounterId?: string; bookingId?: string },
  ): Handler =>
  () => ({
    ...token,
    created_by: user,
    updated_by: user,
    resource_type: "practitioner",
    resource: user,
    booking: { id: bookingId ?? faker.string.uuid() },
    encounter: encounterId && { id: encounterId, patient: token.patient },
  });

const queueBoardUrl = `/facility/${facilityId}/practitioner/${practitionerId}/queues/${queueId}/ongoing`;

const queueBoardHandlers = (
  servicePoints: (typeof roomOne)[],
): Record<string, Handler> => ({
  [`GET /api/v1/facility/${facilityId}/users/${practitionerId}/`]: () => user,
  [`GET /api/v1/facility/${facilityId}/token/queue/${queueId}/`]: () => ({
    ...queue,
    created_by: user,
    updated_by: user,
  }),
  [`GET /api/v1/facility/${facilityId}/token/sub_queue/`]: () => ({
    count: servicePoints.length,
    results: servicePoints,
  }),
});

/** The token card on the queue board that shows this patient. */
const tokenCard = (page: Page, patientName: string) =>
  page
    .getByText(patientName, { exact: true })
    .locator("xpath=ancestor::div[contains(@class, 'shadow')][1]");

test.describe("Serve next patient from the encounter", () => {
  for (const [layout, width] of [
    ["desktop", 1440],
    ["mobile", 390],
  ] as const) {
    test(`serves a waiting patient at the finished token's service point (${layout})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      const patient = makePatient("Current Patient");
      const finishedToken = makeToken(4, {
        status: "FULFILLED",
        sub_queue: roomOne,
        patient,
      });
      const encounter = makeEncounter(
        patient,
        makeAppointment(patient, finishedToken),
        "completed",
      );
      const nextToken = makeToken(5);
      const nextPatient = nextToken.patient as ReturnType<typeof makePatient>;
      const nextEncounter = makeEncounter(
        nextPatient,
        makeAppointment(nextPatient, { ...nextToken, status: "IN_PROGRESS" }),
        "in_progress",
      );
      const updates: unknown[] = [];

      await mockApi(page, {
        [`GET /api/v1/encounter/${encounter.id}/`]: () => encounter,
        [`GET /api/v1/patient/${patient.id}/`]: () => patient,
        [`GET /api/v1/encounter/${nextEncounter.id}/`]: () => nextEncounter,
        [`GET /api/v1/patient/${nextPatient.id}/`]: () => nextPatient,
        [`GET ${tokenPath()}`]: (_, url) =>
          // Nobody is called to Room 1 yet; two patients wait unassigned.
          url.searchParams.get("sub_queue_is_null") === "true"
            ? { count: 2, results: [nextToken] }
            : { count: 0, results: [] },
        [`PUT ${tokenPath(nextToken.id as string)}`]: (request) => {
          updates.push(request.postDataJSON());
          return {
            ...nextToken,
            ...request.postDataJSON(),
            sub_queue: roomOne,
          };
        },
        [`GET ${tokenPath(nextToken.id as string)}`]: tokenHandler(nextToken, {
          encounterId: nextEncounter.id,
        }),
      });

      await page.goto(
        `/facility/${facilityId}/patient/${patient.id}/encounter/${encounter.id}/updates`,
      );
      const bar = page.locator('[data-cy="encounter-appointment-bar"]');
      if (layout === "mobile") {
        await bar
          .getByRole("button", { name: "More Actions", exact: true })
          .click();
      }
      const serveNext =
        layout === "mobile"
          ? page.getByRole("menuitem", { name: /Serve Next Patient/ })
          : bar.getByRole("button", { name: /Serve Next Patient/ });
      await expect(serveNext).toHaveText(/2 waiting/);
      await serveNext.click();

      await expect(page).toHaveURL(
        new RegExp(`/encounter/${nextEncounter.id}/updates`),
      );
      expect(updates).toEqual([
        expect.objectContaining({
          status: "IN_PROGRESS",
          sub_queue: roomOne.id,
        }),
      ]);
    });
  }

  // While the appointment is open, only a served token counts as done.
  for (const status of ["IN_PROGRESS", "CANCELLED"]) {
    test(`hides while the appointment is open and its token is ${status}`, async ({
      page,
    }) => {
      const patient = makePatient("Current Patient");
      const encounter = makeEncounter(
        patient,
        makeAppointment(
          patient,
          makeToken(4, { status, sub_queue: roomOne, patient }),
        ),
        "in_progress",
      );
      await mockApi(page, {
        [`GET /api/v1/encounter/${encounter.id}/`]: () => encounter,
        [`GET /api/v1/patient/${patient.id}/`]: () => patient,
      });

      await page.goto(
        `/facility/${facilityId}/patient/${patient.id}/encounter/${encounter.id}/updates`,
      );
      const bar = page.locator('[data-cy="encounter-appointment-bar"]');
      await expect(bar.getByRole("button", { name: "Complete" })).toBeVisible();
      await expect(
        bar.getByRole("button", { name: /Serve Next Patient/ }),
      ).toHaveCount(0);
    });
  }
});

test.describe("Queue board encounter button", () => {
  for (const servicePoints of [[roomOne], [roomOne, roomTwo]]) {
    test(`moves a waiting token in-service with ${servicePoints.length} service point(s)`, async ({
      page,
    }) => {
      const waitingToken = makeToken(6);
      const patient = waitingToken.patient as ReturnType<typeof makePatient>;
      const encounter = makeEncounter(
        patient,
        makeAppointment(patient, waitingToken),
        "in_progress",
      );
      const updates: unknown[] = [];

      await mockApi(page, {
        ...queueBoardHandlers(servicePoints),
        [`GET ${tokenPath()}`]: (_, url) =>
          url.searchParams.get("sub_queue_is_null") === "true"
            ? { count: 1, results: [waitingToken] }
            : { count: 0, results: [] },
        [`PUT ${tokenPath(waitingToken.id as string)}`]: (request) => {
          updates.push(request.postDataJSON());
          return { ...waitingToken, ...request.postDataJSON() };
        },
        [`GET ${tokenPath(waitingToken.id as string)}`]: tokenHandler(
          waitingToken,
          { encounterId: encounter.id },
        ),
        [`GET /api/v1/encounter/${encounter.id}/`]: () => encounter,
        [`GET /api/v1/patient/${patient.id}/`]: () => patient,
      });

      await page.goto(queueBoardUrl);
      const encounterButton = tokenCard(page, patient.name).getByRole(
        "button",
        { name: "Encounter" },
      );
      const servicePoint = servicePoints.at(-1)!;
      if (servicePoints.length > 1) {
        await encounterButton.click();
        await page
          .getByRole("menuitem", { name: servicePoint.name, exact: true })
          .click();
      } else {
        // A double click moves the token once.
        await encounterButton.dblclick();
      }

      await expect(page).toHaveURL(
        new RegExp(`/encounter/${encounter.id}/updates`),
      );
      expect(updates).toEqual([
        expect.objectContaining({
          status: "IN_PROGRESS",
          sub_queue: servicePoint.id,
        }),
      ]);
    });
  }

  // A user who isn't a superuser: the facility's permissions decide.
  for (const [title, permissions] of [
    ["only opens the encounter without token write permission", []],
    ["moves the token once token write permission loads", ["can_write_token"]],
  ] as const) {
    test(title, async ({ page }) => {
      const waitingToken = makeToken(6);
      const patient = waitingToken.patient as ReturnType<typeof makePatient>;
      const encounter = makeEncounter(
        patient,
        makeAppointment(patient, waitingToken),
        "in_progress",
      );
      const updates: unknown[] = [];
      let loadFacility = () => {};
      const facilityLoaded = new Promise<void>((resolve) => {
        loadFacility = resolve;
      });

      await mockApi(page, {
        ...queueBoardHandlers([roomOne]),
        "GET /api/v1/users/getcurrentuser/": () => ({
          ...user,
          is_superuser: false,
        }),
        [`GET /api/v1/facility/${facilityId}/`]: async () => {
          await facilityLoaded;
          return {
            id: facilityId,
            name: "Test facility",
            permissions,
            features: [],
          };
        },
        [`GET ${tokenPath()}`]: (_, url) =>
          url.searchParams.get("sub_queue_is_null") === "true"
            ? { count: 1, results: [waitingToken] }
            : { count: 0, results: [] },
        [`PUT ${tokenPath(waitingToken.id as string)}`]: (request) => {
          updates.push(request.postDataJSON());
          return { ...waitingToken, ...request.postDataJSON() };
        },
        [`GET ${tokenPath(waitingToken.id as string)}`]: tokenHandler(
          waitingToken,
          { encounterId: encounter.id },
        ),
        [`GET /api/v1/encounter/${encounter.id}/`]: () => encounter,
        [`GET /api/v1/patient/${patient.id}/`]: () => patient,
      });

      await page.goto(queueBoardUrl);
      const encounterButton = tokenCard(page, patient.name).getByRole(
        "button",
        { name: "Encounter" },
      );
      // Until the permissions load, what the button would do is unknown.
      await expect(encounterButton).toBeDisabled();
      loadFacility();
      const encounterOpened = page.waitForRequest(
        (request) =>
          new URL(request.url()).pathname ===
          `/api/v1/encounter/${encounter.id}/`,
      );
      await encounterButton.click();

      await encounterOpened;
      expect(updates).toEqual(
        permissions.length
          ? [
              expect.objectContaining({
                status: "IN_PROGRESS",
                sub_queue: roomOne.id,
              }),
            ]
          : [],
      );
    });
  }

  /** A token being served at Room 1 whose appointment has no encounter yet. */
  async function mockServingToken(
    page: Page,
    schedule: Record<string, unknown>,
  ) {
    const token = makeToken(7, { status: "IN_PROGRESS", sub_queue: roomOne });
    const patient = token.patient as ReturnType<typeof makePatient>;
    const appointment = makeAppointment(patient, token, schedule);
    const encounter = makeEncounter(patient, appointment, "in_progress");
    const creates: unknown[] = [];
    const appointmentUpdates: unknown[] = [];

    await mockApi(page, {
      ...queueBoardHandlers([roomOne]),
      [`GET ${tokenPath()}`]: (_, url) =>
        url.searchParams.get("status") === "IN_PROGRESS" &&
        url.searchParams.get("sub_queue") === roomOne.id
          ? { count: 1, results: [token] }
          : { count: 0, results: [] },
      [`GET ${tokenPath(token.id as string)}`]: (...args) =>
        tokenHandler(token, {
          bookingId: appointment.id,
          encounterId: creates.length ? encounter.id : undefined,
        })(...args),
      [`GET /api/v1/facility/${facilityId}/appointments/${appointment.id}/`]:
        () => appointment,
      [`PUT /api/v1/facility/${facilityId}/appointments/${appointment.id}/`]: (
        request,
      ) => {
        appointmentUpdates.push(request.postDataJSON());
        return appointment;
      },
      ["POST /api/v1/encounter/"]: (request) => {
        creates.push(request.postDataJSON());
        return encounter;
      },
      [`GET /api/v1/encounter/${encounter.id}/`]: () => encounter,
      [`GET /api/v1/patient/${patient.id}/`]: () => patient,
    });
    return { patient, appointment, encounter, creates, appointmentUpdates };
  }

  test("creates the encounter from the schedule and opens it directly", async ({
    page,
  }) => {
    const { patient, appointment, encounter, creates, appointmentUpdates } =
      await mockServingToken(page, {
        encounter_type: "amb",
        organizations: [organization],
        care_team: [],
      });
    const visited: string[] = [];
    page.on("framenavigated", (frame) => {
      if (frame === page.mainFrame()) visited.push(frame.url());
    });

    await page.goto(queueBoardUrl);
    await tokenCard(page, patient.name)
      .getByRole("button", { name: "Encounter" })
      .dblclick();

    await expect(page).toHaveURL(
      new RegExp(`/encounter/${encounter.id}/updates`),
    );
    expect(creates).toEqual([
      expect.objectContaining({
        status: "in_progress",
        encounter_class: "amb",
        organizations: [organization.id],
        appointment: appointment.id,
      }),
    ]);
    expect(appointmentUpdates).toEqual([
      expect.objectContaining({ status: "in_consultation" }),
    ]);
    // Straight from the queue board: no token or appointment page between.
    expect(
      visited.filter((url) => /\/(token|appointments)\//.test(url)),
    ).toEqual([]);

    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`${queueBoardUrl}$`));
    expect(creates).toHaveLength(1);
  });

  test("opens the schedule's form after creating the encounter", async ({
    page,
  }) => {
    const questionnaireId = faker.string.uuid();
    const { patient, encounter, creates } = await mockServingToken(page, {
      encounter_type: "amb",
      organizations: [organization],
      care_team: [],
      questionnaire_id: questionnaireId,
    });

    await page.goto(queueBoardUrl);
    await tokenCard(page, patient.name)
      .getByRole("button", { name: "Encounter" })
      .click();

    await expect(page).toHaveURL(
      new RegExp(`/encounter/${encounter.id}/questionnaire/${questionnaireId}`),
    );
    expect(creates).toHaveLength(1);
  });

  test("opens the appointment's encounter form when the schedule has no defaults", async ({
    page,
  }) => {
    const { patient, appointment, creates } = await mockServingToken(page, {});

    await page.goto(queueBoardUrl);
    await tokenCard(page, patient.name)
      .getByRole("button", { name: "Encounter" })
      .click();

    await expect(page).toHaveURL(
      new RegExp(`/appointments/${appointment.id}\\?from_queue=true`),
    );
    await expect(
      page.getByRole("dialog", { name: "Initiate Patient Encounter" }),
    ).toBeVisible();
    expect(creates).toEqual([]);
  });
});
