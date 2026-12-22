import { faker } from "@faker-js/faker";
import {
  expect,
  test,
  type Locator,
  type Page,
  type Request,
} from "@playwright/test";

test.use({ storageState: { cookies: [], origins: [] } });

const today = new Date().toLocaleDateString("en-CA");
const yesterday = new Date(Date.now() - 86_400_000).toLocaleDateString("en-CA");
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
/** Schedule defaults that let an encounter be created without the form. */
const scheduleDefaults = {
  encounter_type: "amb",
  organizations: [organization],
  care_team: [],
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
type Patient = ReturnType<typeof makePatient>;
type Token = Record<string, unknown>;

const makeToken = (number: number, overrides: Token = {}): Token => ({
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
  patient: Patient,
  token: Token | null,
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
  patient: Patient,
  appointment: Record<string, unknown>,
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
  // Lets staff who aren't superusers open it.
  permissions: ["can_read_encounter"],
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

/** A handler's failed response. */
class ApiError {
  constructor(readonly status = 400) {}
}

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
      const response = await handler(request, url);
      return response instanceof ApiError
        ? route.fulfill({
            status: response.status,
            json: { detail: "Request failed" },
          })
        : route.fulfill({ json: response });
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
    if (url.pathname.endsWith("/timeline/")) {
      return route.fulfill({ json: { events: [], durations: [] } });
    }
    if (url.pathname.endsWith("/wait_times/")) {
      return route.fulfill({ json: { tokens: [] } });
    }
    return route.fulfill({ json: { count: 0, results: [] } });
  });
}

/** A signed-in user who isn't a superuser: the facility's permissions decide. */
const asStaff = (
  permissions: string[],
  facilityLoaded?: Promise<void>,
): Record<string, Handler> => ({
  "GET /api/v1/users/getcurrentuser/": () => ({ ...user, is_superuser: false }),
  [`GET /api/v1/facility/${facilityId}/`]: async () => {
    await facilityLoaded;
    return { id: facilityId, name: "Test facility", permissions, features: [] };
  },
});

const tokenPath = (id = "") =>
  `/api/v1/facility/${facilityId}/token/queue/${queueId}/token/${id ? `${id}/` : ""}`;

/** Where opening a token's encounter leads. */
const destinations = {
  encounter: "opens its encounter",
  schedule: "creates the encounter from the schedule and opens it",
  questionnaire: "creates the encounter and opens the schedule's form",
  form: "opens the appointment's encounter form without schedule defaults",
  "walk-in": "lands on the patient search for a walk-in without a booking",
} as const;
type Destination = keyof typeof destinations;
const destinationEntries = Object.entries(destinations) as [
  Destination,
  string,
][];

/**
 * Serves the token (its moves, its detail) and what opening it leads to, and
 * records the calls on the way. `events` lists the token's moves and opens in
 * order.
 */
function mockDestination(token: Token, destination: Destination) {
  const patient = token.patient as Patient;
  const questionnaireId = faker.string.uuid();
  const appointment = makeAppointment(
    patient,
    token,
    destination === "schedule"
      ? scheduleDefaults
      : destination === "questionnaire"
        ? { ...scheduleDefaults, questionnaire_id: questionnaireId }
        : {},
  );
  const encounter = makeEncounter(patient, appointment, "in_progress");
  const events: string[] = [];
  const updates: unknown[] = [];
  const creates: unknown[] = [];
  const appointmentUpdates: unknown[] = [];

  const handlers: Record<string, Handler> = {
    [`PUT ${tokenPath(token.id as string)}`]: (request) => {
      const update = request.postDataJSON();
      events.push("move");
      updates.push(update);
      return {
        ...token,
        ...update,
        sub_queue: [roomOne, roomTwo].find(({ id }) => id === update.sub_queue),
      };
    },
    [`GET ${tokenPath(token.id as string)}`]: () => {
      events.push("open");
      return {
        ...token,
        created_by: user,
        updated_by: user,
        resource_type: "practitioner",
        resource: user,
        booking: destination === "walk-in" ? null : { id: appointment.id },
        encounter:
          destination === "encounter" || creates.length
            ? { id: encounter.id, patient }
            : null,
      };
    },
    [`GET /api/v1/facility/${facilityId}/appointments/${appointment.id}/`]:
      () => appointment,
    [`PUT /api/v1/facility/${facilityId}/appointments/${appointment.id}/`]: (
      request,
    ) => {
      appointmentUpdates.push(request.postDataJSON());
      return appointment;
    },
    "POST /api/v1/encounter/": (request) => {
      creates.push(request.postDataJSON());
      return encounter;
    },
    [`GET /api/v1/encounter/${encounter.id}/`]: () => encounter,
    [`GET /api/v1/patient/${patient.id}/`]: () => patient,
    "POST /api/v1/patient/search_retrieve/": () => patient,
  };

  /** Checks the page it lands on, and what was created on the way. */
  const expectLanded = async (page: Page) => {
    if (destination === "encounter" || destination === "schedule") {
      await expect(page).toHaveURL(
        new RegExp(`/encounter/${encounter.id}/updates`),
      );
    }
    if (destination === "questionnaire") {
      await expect(page).toHaveURL(
        new RegExp(
          `/encounter/${encounter.id}/questionnaire/${questionnaireId}`,
        ),
      );
    }
    if (destination === "form") {
      await expect(page).toHaveURL(
        new RegExp(`/appointments/${appointment.id}\\?from_queue=true`),
      );
      await expect(
        page.getByRole("dialog", { name: "Initiate Patient Encounter" }),
      ).toBeVisible();
    }
    if (destination === "walk-in") {
      await expect(page).toHaveURL(/\/patients\/home\?.*flow=queue/);
      await expect(
        page.getByText("Create Encounter", { exact: true }).first(),
      ).toBeVisible();
    }
    if (destination === "schedule" || destination === "questionnaire") {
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
    } else {
      expect(creates).toEqual([]);
    }
  };

  return {
    patient,
    appointment,
    encounter,
    events,
    updates,
    creates,
    handlers,
    expectLanded,
  };
}

const servedAt = (servicePoint: typeof roomOne) => [
  expect.objectContaining({
    status: "IN_PROGRESS",
    sub_queue: servicePoint.id,
  }),
];

/** A response held back until `release()`. */
function hold() {
  let release = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { released, release };
}

/** What blocks the page while a token moves and its encounter opens. */
const progress = (page: Page) =>
  page.getByRole("dialog", { name: "Opening encounter" });

test.describe("Queue board encounter button", () => {
  const queueBoardUrl = `/facility/${facilityId}/practitioner/${practitionerId}/queues/${queueId}/ongoing`;

  /** The queue board, with this token in the column it belongs to. */
  async function openQueueBoard(
    page: Page,
    token: Token,
    handlers: Record<string, Handler>,
    servicePoints = [roomOne],
  ) {
    await mockApi(page, {
      [`GET /api/v1/facility/${facilityId}/users/${practitionerId}/`]: () =>
        user,
      [`GET /api/v1/facility/${facilityId}/token/queue/${queueId}/`]: () => ({
        ...queue,
        created_by: user,
        updated_by: user,
      }),
      [`GET /api/v1/facility/${facilityId}/token/sub_queue/`]: () => ({
        count: servicePoints.length,
        results: servicePoints,
      }),
      [`GET ${tokenPath()}`]: (_, url) => {
        const subQueue = token.sub_queue as typeof roomOne | undefined;
        const listed =
          url.searchParams.get("status") === token.status &&
          (subQueue
            ? url.searchParams.get("sub_queue") === subQueue.id
            : !url.searchParams.has("sub_queue"));
        return listed
          ? { count: 1, results: [token] }
          : { count: 0, results: [] };
      },
      ...handlers,
    });
    await page.goto(queueBoardUrl);
  }

  const encounterButton = (page: Page, token: Token) =>
    page
      .getByText((token.patient as Patient).name, { exact: true })
      .locator("xpath=ancestor::div[contains(@class, 'shadow')][1]")
      .getByRole("button", { name: "Encounter" });

  for (const [destination, description] of destinationEntries) {
    test(`moves a waiting token in-service, then ${description}`, async ({
      page,
    }) => {
      const token = makeToken(6);
      const target = mockDestination(token, destination);
      await openQueueBoard(page, token, target.handlers);

      // A double click moves the token once (and creates one encounter).
      await encounterButton(page, token).dblclick();

      await target.expectLanded(page);
      expect(target.updates).toEqual(servedAt(roomOne));
      expect(target.events.slice(0, 2)).toEqual(["move", "open"]);
    });
  }

  test("blocks the board until the encounter it creates has opened", async ({
    page,
  }) => {
    const token = makeToken(6);
    const target = mockDestination(token, "schedule");
    const create = target.handlers["POST /api/v1/encounter/"];
    const creating = hold();
    await openQueueBoard(page, token, {
      ...target.handlers,
      "POST /api/v1/encounter/": async (...args) => {
        await creating.released;
        return create(...args);
      },
    });

    await encounterButton(page, token).click();

    await expect(progress(page)).toBeVisible();
    // The board behind it is inert.
    await expect(encounterButton(page, token)).toBeHidden();
    creating.release();
    await target.expectLanded(page);
    await expect(progress(page)).toBeHidden();
  });

  test("moves a waiting token at the service point picked from the menu", async ({
    page,
  }) => {
    const token = makeToken(6);
    const target = mockDestination(token, "encounter");
    await openQueueBoard(page, token, target.handlers, [roomOne, roomTwo]);

    await encounterButton(page, token).click();
    await page.getByRole("menuitem", { name: "Room 2", exact: true }).click();

    await target.expectLanded(page);
    expect(target.updates).toEqual(servedAt(roomTwo));
  });

  test("moves a token called to a service point there, without asking", async ({
    page,
  }) => {
    const token = makeToken(6, { sub_queue: roomTwo });
    const target = mockDestination(token, "encounter");
    await openQueueBoard(page, token, target.handlers, [roomOne, roomTwo]);

    await encounterButton(page, token).click();

    await target.expectLanded(page);
    expect(target.updates).toEqual(servedAt(roomTwo));
  });

  test("moves a token awaiting recall in-service", async ({ page }) => {
    const token = makeToken(6, { status: "UNFULFILLED" });
    const target = mockDestination(token, "encounter");
    await openQueueBoard(page, token, {
      ...target.handlers,
      [`GET /api/v1/facility/${facilityId}/token/queue/${queueId}/summary/`]:
        () => ({ [category.name]: { UNFULFILLED: 1 } }),
    });

    await page.getByRole("button", { name: "Awaiting Re-Call" }).click();
    await encounterButton(page, token).click();

    await target.expectLanded(page);
    expect(target.updates).toEqual(servedAt(roomOne));
  });

  test("opens a created encounter straight from the board, and back returns there", async ({
    page,
  }) => {
    // Already in service: opening it doesn't move it.
    const token = makeToken(7, { status: "IN_PROGRESS", sub_queue: roomOne });
    const target = mockDestination(token, "schedule");
    const visited: string[] = [];
    page.on("framenavigated", (frame) => {
      if (frame === page.mainFrame()) visited.push(frame.url());
    });
    await openQueueBoard(page, token, target.handlers);

    await encounterButton(page, token).click();

    await target.expectLanded(page);
    expect(target.updates).toEqual([]);
    // No token or appointment page between.
    expect(
      visited.filter((url) => /\/(token|appointments)\//.test(url)),
    ).toEqual([]);

    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`${queueBoardUrl}$`));
    expect(target.creates).toHaveLength(1);
  });

  test("only opens the encounter when the board has no service point", async ({
    page,
  }) => {
    const token = makeToken(6);
    const target = mockDestination(token, "encounter");
    await openQueueBoard(page, token, target.handlers, []);

    await encounterButton(page, token).click();

    await target.expectLanded(page);
    expect(target.updates).toEqual([]);
  });

  for (const [title, permissions] of [
    ["only opens the encounter without token write permission", []],
    ["moves the token once token write permission loads", ["can_write_token"]],
  ] as const) {
    test(title, async ({ page }) => {
      const token = makeToken(6);
      const target = mockDestination(token, "encounter");
      const facility = hold();
      await openQueueBoard(page, token, {
        ...target.handlers,
        ...asStaff([...permissions], facility.released),
      });

      // Until the permissions load, what the button would do is unknown.
      await expect(encounterButton(page, token)).toBeDisabled();
      facility.release();
      await encounterButton(page, token).click();

      await target.expectLanded(page);
      expect(target.updates).toEqual(
        permissions.length ? servedAt(roomOne) : [],
      );
    });
  }

  test("stays on the board when moving the token fails, and can retry", async ({
    page,
  }) => {
    const token = makeToken(6);
    const target = mockDestination(token, "encounter");
    const move = target.handlers[`PUT ${tokenPath(token.id as string)}`];
    let failures = 1;
    await openQueueBoard(page, token, {
      ...target.handlers,
      [`PUT ${tokenPath(token.id as string)}`]: (...args) =>
        failures-- > 0 ? new ApiError() : move(...args),
    });

    const failed = page.waitForResponse(
      (response) => response.request().method() === "PUT",
    );
    await encounterButton(page, token).click();
    expect((await failed).status()).toBe(400);

    await expect(progress(page)).toBeHidden();
    await expect(encounterButton(page, token)).toBeEnabled();
    await expect(page).toHaveURL(new RegExp(`${queueBoardUrl}$`));
    expect(target.events).toEqual([]);

    await encounterButton(page, token).click();
    await target.expectLanded(page);
    expect(target.updates).toEqual(servedAt(roomOne));
  });

  test("opens the appointment's form when creating the encounter fails", async ({
    page,
  }) => {
    const token = makeToken(7, { status: "IN_PROGRESS", sub_queue: roomOne });
    const target = mockDestination(token, "schedule");
    let attempts = 0;
    await openQueueBoard(page, token, {
      ...target.handlers,
      "POST /api/v1/encounter/": () => {
        attempts++;
        return new ApiError();
      },
    });

    await encounterButton(page, token).click();

    await expect(page).toHaveURL(
      new RegExp(`/appointments/${target.appointment.id}\\?from_queue=true`),
    );
    await expect(
      page.getByRole("dialog", { name: "Initiate Patient Encounter" }),
    ).toBeVisible();
    expect(attempts).toBe(1);
  });

  test("opens the created encounter even when the appointment can't be updated", async ({
    page,
  }) => {
    const token = makeToken(7, { status: "IN_PROGRESS", sub_queue: roomOne });
    const target = mockDestination(token, "schedule");
    await openQueueBoard(page, token, {
      ...target.handlers,
      [`PUT /api/v1/facility/${facilityId}/appointments/${target.appointment.id}/`]:
        () => new ApiError(),
    });

    await encounterButton(page, token).click();

    await expect(page).toHaveURL(
      new RegExp(`/encounter/${target.encounter.id}/updates`),
    );
    expect(target.creates).toHaveLength(1);
  });

  // As with "Start consultation", only within a day of the slot.
  for (const [when, days] of [
    ["passed", -2],
    ["ahead", 2],
  ] as const) {
    test(`opens the appointment, creating nothing, for a slot two days ${when}`, async ({
      page,
    }) => {
      const token = makeToken(7, { status: "IN_PROGRESS", sub_queue: roomOne });
      const target = mockDestination(token, "schedule");
      target.appointment.token_slot.start_datetime = new Date(
        Date.now() + days * 86_400_000,
      ).toISOString();
      await openQueueBoard(page, token, target.handlers);

      await encounterButton(page, token).click();

      await expect(page).toHaveURL(
        new RegExp(`/appointments/${target.appointment.id}\\?from_queue=true`),
      );
      expect(target.creates).toEqual([]);
    });
  }
});

test.describe("Serve next patient from the encounter", () => {
  /**
   * Opens the encounter of a patient whose token was served at Room 1, with
   * `handlers` serving the rest. `token` and `appointment` override theirs;
   * `token: null` books the appointment without one. `encounterStatus` is
   * "completed" unless given.
   */
  async function openServedEncounter(
    page: Page,
    handlers: Record<string, Handler>,
    {
      token = {},
      appointment = {},
      encounterStatus = "completed",
    }: {
      token?: Token | null;
      appointment?: Record<string, unknown>;
      encounterStatus?: string;
    } = {},
  ) {
    const patient = makePatient("Current Patient");
    const servedToken =
      token &&
      makeToken(4, {
        status: "FULFILLED",
        sub_queue: roomOne,
        patient,
        ...token,
      });
    const encounter = makeEncounter(
      patient,
      { ...makeAppointment(patient, servedToken), ...appointment },
      encounterStatus,
    );
    await mockApi(page, {
      [`GET /api/v1/encounter/${encounter.id}/`]: () => encounter,
      [`GET /api/v1/patient/${patient.id}/`]: () => patient,
      ...handlers,
    });
    await page.goto(
      `/facility/${facilityId}/patient/${patient.id}/encounter/${encounter.id}/updates`,
    );
    const bar = page.locator('[data-cy="encounter-appointment-bar"]');
    return {
      encounter,
      bar,
      serveNext: bar.getByRole("button", { name: /Serve Next Patient/ }),
    };
  }

  /** Lists `next` as waiting unassigned, `count` patients in all. */
  const waiting =
    (next: Token, count = 1): Handler =>
    (_, url) =>
      url.searchParams.get("sub_queue_is_null") === "true"
        ? { count, results: [next] }
        : { count: 0, results: [] };

  for (const [destination, description] of destinationEntries) {
    test(`serves the next waiting patient, then ${description}`, async ({
      page,
    }) => {
      const next = makeToken(5);
      const target = mockDestination(next, destination);
      // Nobody is called to Room 1 yet; two patients wait unassigned.
      const { serveNext } = await openServedEncounter(page, {
        ...target.handlers,
        [`GET ${tokenPath()}`]: waiting(next, 2),
      });

      await expect(serveNext).toHaveText(/2 waiting/);
      // A double click serves one patient.
      await serveNext.dblclick();

      await target.expectLanded(page);
      expect(target.updates).toEqual(servedAt(roomOne));
      expect(target.events.slice(0, 2)).toEqual(["move", "open"]);
    });
  }

  test("serves the next patient from the compact menu on mobile, blocking the page meanwhile", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    const next = makeToken(5);
    const target = mockDestination(next, "encounter");
    const move = target.handlers[`PUT ${tokenPath(next.id as string)}`];
    const moving = hold();
    const { bar } = await openServedEncounter(page, {
      ...target.handlers,
      [`GET ${tokenPath()}`]: waiting(next, 2),
      [`PUT ${tokenPath(next.id as string)}`]: async (...args) => {
        await moving.released;
        return move(...args);
      },
    });

    const moreActions = bar.getByRole("button", {
      name: "More Actions",
      exact: true,
    });
    await moreActions.click();
    const serveNext = page.getByRole("menuitem", {
      name: /Serve Next Patient/,
    });
    await expect(serveNext).toHaveText(/2 waiting/);
    await serveNext.click();

    // The menu has closed; the page behind stays blocked.
    await expect(progress(page)).toBeVisible();
    await expect(moreActions).toBeHidden();
    moving.release();
    await target.expectLanded(page);
    await expect(progress(page)).toBeHidden();
    expect(target.updates).toEqual(servedAt(roomOne));
  });

  test("serves a patient already called to the service point first", async ({
    page,
  }) => {
    const called = makeToken(5, { sub_queue: roomOne });
    const waitingToken = makeToken(6);
    const target = mockDestination(called, "encounter");
    const skipped = mockDestination(waitingToken, "encounter");
    const { serveNext } = await openServedEncounter(page, {
      ...skipped.handlers,
      ...target.handlers,
      [`GET ${tokenPath()}`]: (request, url) =>
        url.searchParams.get("sub_queue") === roomOne.id
          ? { count: 1, results: [called] }
          : waiting(waitingToken, 2)(request, url),
    });

    await expect(serveNext).toHaveText(/3 waiting/);
    await serveNext.click();

    await target.expectLanded(page);
    expect(target.updates).toEqual(servedAt(roomOne));
    expect(skipped.updates).toEqual([]);
  });

  test("serves the category the queue board set for the service point", async ({
    page,
  }) => {
    const followUp = {
      ...category,
      id: faker.string.uuid(),
      name: "Follow-up",
      shorthand: "FU",
      default: false,
    };
    const preferred = makeToken(5, { category: followUp });
    const target = mockDestination(preferred, "encounter");
    await page.addInitScript(
      (value) =>
        localStorage.setItem(
          "care_queues_preferred_service_point_category",
          value,
        ),
      JSON.stringify({ [roomOne.id]: followUp.id }),
    );
    const { serveNext } = await openServedEncounter(page, {
      ...target.handlers,
      [`GET ${tokenPath()}`]: (request, url) =>
        url.searchParams.get("category") === followUp.id
          ? waiting(preferred, 1)(request, url)
          : waiting(makeToken(6), 3)(request, url),
    });

    await expect(serveNext).toHaveText(/1 waiting/);
    await serveNext.click();

    await target.expectLanded(page);
    expect(target.updates).toEqual(servedAt(roomOne));
  });

  for (const servicePoints of [[roomOne], [roomOne, roomTwo]]) {
    test(`picks the service point when the served token had none (${servicePoints.length} active)`, async ({
      page,
    }) => {
      const next = makeToken(5);
      const target = mockDestination(next, "encounter");
      const servicePoint = servicePoints.at(-1)!;
      const { serveNext } = await openServedEncounter(
        page,
        {
          ...target.handlers,
          [`GET /api/v1/facility/${facilityId}/token/sub_queue/`]: () => ({
            count: servicePoints.length,
            results: servicePoints,
          }),
          // One waits unassigned, three are yet to be served in all.
          [`GET ${tokenPath()}`]: (_, url) =>
            url.searchParams.has("sub_queue")
              ? { count: 0, results: [] }
              : {
                  count: url.searchParams.has("sub_queue_is_null") ? 1 : 3,
                  results: [next],
                },
        },
        { token: { sub_queue: null } },
      );

      // With one service point, who it would serve; else everyone waiting.
      await expect(serveNext).toHaveText(
        servicePoints.length > 1 ? /3 waiting/ : /1 waiting/,
      );
      await serveNext.click();
      if (servicePoints.length > 1) {
        await page
          .getByRole("menuitem", { name: servicePoint.name, exact: true })
          .click();
      }

      await target.expectLanded(page);
      expect(target.updates).toEqual(servedAt(servicePoint));
    });
  }

  test("is disabled while nobody is waiting", async ({ page }) => {
    const { serveNext } = await openServedEncounter(page, {});

    await expect(serveNext).toHaveText(/0 waiting/);
    await expect(serveNext).toBeDisabled();
  });

  test("stays on the encounter when the last patient was just taken", async ({
    page,
  }) => {
    const next = makeToken(5);
    const target = mockDestination(next, "encounter");
    let taken = false;
    const { encounter, serveNext } = await openServedEncounter(page, {
      ...target.handlers,
      [`GET ${tokenPath()}`]: (request, url) =>
        taken ? { count: 0, results: [] } : waiting(next)(request, url),
    });

    await expect(serveNext).toHaveText(/1 waiting/);
    // Another clinician serves them first.
    taken = true;
    await serveNext.click();

    await expect(
      page.getByText("No patient is waiting in this queue"),
    ).toBeVisible();
    await expect(progress(page)).toBeHidden();
    await expect(serveNext).toHaveText(/0 waiting/);
    await expect(page).toHaveURL(
      new RegExp(`/encounter/${encounter.id}/updates`),
    );
    expect(target.updates).toEqual([]);
  });

  test("stays on the encounter when serving fails, and can retry", async ({
    page,
  }) => {
    const next = makeToken(5);
    const target = mockDestination(next, "encounter");
    const move = target.handlers[`PUT ${tokenPath(next.id as string)}`];
    let failures = 1;
    const { encounter, serveNext } = await openServedEncounter(page, {
      ...target.handlers,
      [`GET ${tokenPath()}`]: waiting(next),
      [`PUT ${tokenPath(next.id as string)}`]: (...args) =>
        failures-- > 0 ? new ApiError() : move(...args),
    });

    await expect(serveNext).toHaveText(/1 waiting/);
    const failed = page.waitForResponse(
      (response) => response.request().method() === "PUT",
    );
    await serveNext.click();
    expect((await failed).status()).toBe(400);

    await expect(progress(page)).toBeHidden();
    await expect(serveNext).toBeEnabled();
    await expect(page).toHaveURL(
      new RegExp(`/encounter/${encounter.id}/updates`),
    );
    expect(target.events).toEqual([]);

    await serveNext.click();
    await target.expectLanded(page);
    expect(target.updates).toEqual(servedAt(roomOne));
  });

  test.describe("before the encounter is complete", () => {
    const inService = { id: faker.string.uuid(), status: "IN_PROGRESS" };
    const openEncounter = { token: inService, encounterStatus: "in_progress" };

    /** Serves the batch request; records each one, unless it fails. */
    function mockBatch(failures = 0) {
      const batches: unknown[] = [];
      const handlers: Record<string, Handler> = {
        "POST /api/v1/batch_requests/": (request) => {
          const { requests } = request.postDataJSON();
          if (failures-- > 0) return new ApiError();
          batches.push(requests);
          return {
            results: requests.map(
              (r: { reference_id: string; body: unknown }) => ({
                reference_id: r.reference_id,
                status_code: 200,
                data: r.body,
              }),
            ),
          };
        },
      };
      return { batches, handlers };
    }

    const recalled = (token: Token) => ({
      url: tokenPath(token.id as string),
      method: "PUT",
      reference_id: "recall-token",
      body: { status: "UNFULFILLED", note: "", sub_queue: null },
    });
    const servedNext = (token: Token) => ({
      url: tokenPath(token.id as string),
      method: "PUT",
      reference_id: "serve-next-token",
      body: { status: "IN_PROGRESS", note: "", sub_queue: roomOne.id },
    });

    /** Opens the menu beside "Complete" and finds the item in it. */
    async function openMenuItem(page: Page, bar: Locator) {
      await bar
        .getByRole("button", { name: "More Actions", exact: true })
        .click();
      return page.getByRole("menuitem", { name: /Serve Next Patient/ });
    }

    test("moves the token in service to awaiting recall, then serves the next patient", async ({
      page,
    }) => {
      const next = makeToken(5);
      const target = mockDestination(next, "encounter");
      const batch = mockBatch();
      const { bar, serveNext } = await openServedEncounter(
        page,
        {
          ...target.handlers,
          ...batch.handlers,
          [`GET ${tokenPath()}`]: waiting(next, 2),
        },
        openEncounter,
      );

      await expect(
        bar.getByRole("button", { name: "Complete", exact: true }),
      ).toBeVisible();
      await expect(serveNext).toHaveCount(0);
      const item = await openMenuItem(page, bar);
      await expect(item).toContainText("Moves this token to Awaiting Re-Call");
      await expect(item).toContainText("2 waiting");
      await item.click();

      await target.expectLanded(page);
      // One atomic request moves both tokens.
      expect(batch.batches).toEqual([[recalled(inService), servedNext(next)]]);
      expect(target.updates).toEqual([]);
    });

    test("serves the next patient from the compact menu's encounter group on mobile", async ({
      page,
    }) => {
      await page.setViewportSize({ width: 390, height: 900 });
      const next = makeToken(5);
      const target = mockDestination(next, "encounter");
      const batch = mockBatch();
      const { bar } = await openServedEncounter(
        page,
        {
          ...target.handlers,
          ...batch.handlers,
          [`GET ${tokenPath()}`]: waiting(next),
        },
        openEncounter,
      );

      await bar
        .getByRole("button", { name: "More Actions", exact: true })
        .click();
      const item = page
        .getByRole("group", { name: "Encounter", exact: true })
        .getByRole("menuitem", { name: /Serve Next Patient/ });
      await expect(item).toContainText("Moves this token to Awaiting Re-Call");
      await item.click();

      await target.expectLanded(page);
      expect(batch.batches).toEqual([[recalled(inService), servedNext(next)]]);
    });

    test("only serves the next patient when the token already awaits recall", async ({
      page,
    }) => {
      const next = makeToken(5);
      const target = mockDestination(next, "encounter");
      const batch = mockBatch();
      const { bar } = await openServedEncounter(
        page,
        {
          ...target.handlers,
          ...batch.handlers,
          [`GET /api/v1/facility/${facilityId}/token/sub_queue/`]: () => ({
            count: 1,
            results: [roomOne],
          }),
          [`GET ${tokenPath()}`]: waiting(next),
        },
        {
          token: { status: "UNFULFILLED", sub_queue: null },
          encounterStatus: "in_progress",
        },
      );

      const item = await openMenuItem(page, bar);
      await expect(item).toContainText("1 waiting");
      await expect(item).not.toContainText("Awaiting Re-Call");
      await item.click();

      await target.expectLanded(page);
      expect(batch.batches).toEqual([[servedNext(next)]]);
    });

    test("keeps the token in service when the last patient was just taken", async ({
      page,
    }) => {
      const next = makeToken(5);
      const batch = mockBatch();
      let taken = false;
      const { encounter, bar } = await openServedEncounter(
        page,
        {
          ...batch.handlers,
          [`GET ${tokenPath()}`]: (request, url) =>
            taken ? { count: 0, results: [] } : waiting(next)(request, url),
        },
        openEncounter,
      );

      const item = await openMenuItem(page, bar);
      await expect(item).toContainText("1 waiting");
      // Another clinician serves them first.
      taken = true;
      await item.click();

      await expect(
        page.getByText("No patient is waiting in this queue"),
      ).toBeVisible();
      await expect(page).toHaveURL(
        new RegExp(`/encounter/${encounter.id}/updates`),
      );
      expect(batch.batches).toEqual([]);
      await openMenuItem(page, bar);
      await expect(item).toContainText("0 waiting");
      await expect(item).toBeDisabled();
    });

    test("stays on the encounter when the request fails, and can retry", async ({
      page,
    }) => {
      const next = makeToken(5);
      const target = mockDestination(next, "encounter");
      const batch = mockBatch(1);
      const { encounter, bar } = await openServedEncounter(
        page,
        {
          ...target.handlers,
          ...batch.handlers,
          [`GET ${tokenPath()}`]: waiting(next),
        },
        openEncounter,
      );

      const failed = page.waitForResponse((response) =>
        response.url().endsWith("/api/v1/batch_requests/"),
      );
      await (await openMenuItem(page, bar)).click();
      expect((await failed).status()).toBe(400);

      await expect(progress(page)).toBeHidden();
      await expect(page).toHaveURL(
        new RegExp(`/encounter/${encounter.id}/updates`),
      );
      expect(target.events).toEqual([]);

      await (await openMenuItem(page, bar)).click();
      await target.expectLanded(page);
      expect(batch.batches).toEqual([[recalled(inService), servedNext(next)]]);
    });

    test("hides while the token still waits to be served", async ({ page }) => {
      const facilityLoaded = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname ===
          `/api/v1/facility/${facilityId}/`,
      );
      const { bar } = await openServedEncounter(
        page,
        { [`GET ${tokenPath()}`]: waiting(makeToken(5)) },
        {
          token: { status: "CREATED", sub_queue: roomOne },
          encounterStatus: "in_progress",
        },
      );

      await facilityLoaded;
      const item = await openMenuItem(page, bar);
      await expect(
        page.getByRole("menuitem", { name: /Mark as Complete/ }),
      ).toBeVisible();
      await expect(item).toHaveCount(0);
    });
  });

  const visibility: [
    string,
    boolean,
    Parameters<typeof openServedEncounter>[2],
    Record<string, Handler>?,
  ][] = [
    [
      "shows to staff with token write permission",
      true,
      {},
      asStaff(["can_write_token"]),
    ],
    [
      "shows once a cancelled token's appointment is closed",
      true,
      { token: { status: "CANCELLED" }, appointment: { status: "noshow" } },
    ],
    [
      "shows once an entered-in-error token's appointment is closed",
      true,
      {
        token: { status: "ENTERED_IN_ERROR" },
        appointment: { status: "entered_in_error" },
      },
    ],
    ["hides without token write permission", false, {}, asStaff([])],
    [
      "hides while the token is being served",
      false,
      { token: { status: "IN_PROGRESS" } },
    ],
    [
      "hides while a cancelled token's appointment is open",
      false,
      { token: { status: "CANCELLED" } },
    ],
    [
      "hides while the token still waits, even with the appointment closed",
      false,
      { token: { status: "CREATED" }, appointment: { status: "fulfilled" } },
    ],
    [
      "hides for a token of an earlier day",
      false,
      { token: { queue: { ...queue, date: yesterday } } },
    ],
    ["hides when the appointment has no token", false, { token: null }],
    [
      "hides when the token had no service point and none is active",
      false,
      { token: { sub_queue: null } },
    ],
  ];

  for (const [title, shown, options, handlers = {}] of visibility) {
    test(title, async ({ page }) => {
      const facilityLoaded = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname ===
          `/api/v1/facility/${facilityId}/`,
      );
      const { bar, serveNext } = await openServedEncounter(
        page,
        handlers,
        options,
      );

      await facilityLoaded;
      await expect(bar).toBeVisible();
      await expect(serveNext).toHaveCount(shown ? 1 : 0);
    });
  }
});
