import { faker } from "@faker-js/faker";
import {
  expect,
  type APIRequestContext,
  type APIResponse,
  type Page,
} from "@playwright/test";
import { addDays, format } from "date-fns";

import type { TagConfig } from "@/types/emr/tagConfig/tagConfig";
import type {
  AppointmentRead,
  AppointmentStatus,
  ScheduleEncounterDefaultsRequest,
  ScheduleException,
  TokenSlot,
} from "@/types/scheduling/schedule";
import type { TokenRead } from "@/types/tokens/token/token";
import type { TokenCategoryRead } from "@/types/tokens/tokenCategory/tokenCategory";
import type { TokenQueueRead } from "@/types/tokens/tokenQueue/tokenQueue";
import type { TokenSubQueueRead } from "@/types/tokens/tokenSubQueue/tokenSubQueue";

import { retryOnCreateLock } from "tests/helper/createLock";
import { createTestPatient } from "tests/helper/patient";
import { ApiError } from "tests/helper/roleUser";
import { getFacilityId } from "tests/support/facilityId";

import { setFacilityPublic } from "./facilitySeed";
import { adminApiHeaders, apiBaseUrl } from "./questionnaireV2";

/**
 * API seeding for scheduling: schedules, slots, appointments, tokens, queues,
 * service points, exceptions, appointment tags, and patient sign-in for the
 * patient portal. Every call runs as the admin superuser and defaults to the
 * fixture facility (`facilityId` overrides it).
 */

export { createHealthcareService } from "./facilitySeed";

export type SchedulableResourceType =
  "practitioner" | "location" | "healthcare_service";

/** What a schedule, queue, service point or exception belongs to. */
export interface SchedulableResource {
  resourceType: SchedulableResourceType;
  /** A user id (practitioner), location id or healthcare service id. */
  resourceId: string;
}

/** The OTP that non-production backends accept for every phone number. */
export const PATIENT_TEST_OTP = "45612";

async function json<T>(response: APIResponse): Promise<T> {
  expect(
    response.ok(),
    `${response.url()}: ${response.status()} ${await response.text()}`,
  ).toBe(true);
  return (await response.json()) as T;
}

/**
 * Sends `send` again while Care refuses it for a lock (423): it books one
 * appointment at a time per practitioner, location or service, and adds one
 * token at a time to a queue. Returns the parsed body of the 2xx response.
 */
async function lockedJson<T>(send: () => Promise<APIResponse>): Promise<T> {
  return retryOnCreateLock(async () => {
    const response = await send();
    const body = await response.text();
    if (!response.ok()) {
      throw new ApiError(
        response.status(),
        body,
        `${response.url()}: ${response.status()} ${body}`,
      );
    }
    return JSON.parse(body) as T;
  });
}

const facilityUrl = (facilityId: string) =>
  `${apiBaseUrl()}/api/v1/facility/${facilityId}`;

const asDay = (day: string | Date) =>
  typeof day === "string" ? day : format(day, "yyyy-MM-dd");

const asTime = (time: string) => (time.length === 5 ? `${time}:00` : time);

/** The admin user's id: the practitioner resource of the default schedule. */
export async function getAdminUserId(
  request: APIRequestContext,
): Promise<string> {
  const user = await json<{ id: string }>(
    await request.get(`${apiBaseUrl()}/api/v1/users/getcurrentuser/`, {
      headers: adminApiHeaders(),
    }),
  );
  return user.id;
}

export interface CreateScheduleOptions {
  facilityId?: string;
  /** Defaults to a practitioner schedule for the admin user. */
  resourceType?: SchedulableResourceType;
  resourceId?: string;
  /** First valid day (`yyyy-MM-dd` or a Date). Defaults to two days from now. */
  day?: string | Date;
  /** Last valid day. Defaults to `day`. */
  until?: string | Date;
  /** Session weekdays, 0 = Monday … 6 = Sunday. Defaults to every day. */
  daysOfWeek?: number[];
  /** Session start, `HH:mm` or `HH:mm:ss`. Defaults to `09:00`. */
  start?: string;
  /** Session end. Defaults to `10:00`. */
  end?: string;
  slotMinutes?: number;
  tokensPerSlot?: number;
  /** Public schedules are offered for online booking. */
  isPublic?: boolean;
  name?: string;
  sessionName?: string;
  reason?: string;
  /** Encounter type, departments, care team and form for encounters started from its appointments. */
  encounterDefaults?: ScheduleEncounterDefaultsRequest;
}

export interface CreatedSchedule extends SchedulableResource {
  id: string;
  name: string;
  facilityId: string;
  /** The first valid day, `yyyy-MM-dd`. */
  day: string;
}

/** Creates a schedule template with one appointment session through the API. */
export async function createSchedule(
  request: APIRequestContext,
  {
    facilityId = getFacilityId(),
    resourceType = "practitioner",
    resourceId,
    day = addDays(new Date(), 2),
    until = day,
    daysOfWeek = [0, 1, 2, 3, 4, 5, 6],
    start = "09:00",
    end = "10:00",
    slotMinutes = 15,
    tokensPerSlot = 10,
    isPublic = false,
    name = `E2E schedule ${faker.string.alphanumeric(8)}`,
    sessionName = "E2E session",
    reason = "E2E schedule",
    encounterDefaults = {},
  }: CreateScheduleOptions = {},
): Promise<CreatedSchedule> {
  const resource =
    resourceId ??
    (resourceType === "practitioner"
      ? await getAdminUserId(request)
      : undefined);
  expect(
    resource,
    `A ${resourceType} schedule needs a resourceId`,
  ).toBeTruthy();
  const schedule = await json<{ id: string }>(
    await request.post(`${facilityUrl(facilityId)}/schedule/`, {
      headers: adminApiHeaders(),
      data: {
        name,
        resource_type: resourceType,
        resource_id: resource,
        is_public: isPublic,
        valid_from: `${asDay(day)}T00:00:00`,
        valid_to: `${asDay(until)}T23:59:59`,
        availabilities: [
          {
            name: sessionName,
            slot_type: "appointment",
            slot_size_in_minutes: slotMinutes,
            tokens_per_slot: tokensPerSlot,
            reason,
            availability: daysOfWeek.map((day_of_week) => ({
              day_of_week,
              start_time: asTime(start),
              end_time: asTime(end),
            })),
          },
        ],
        ...encounterDefaults,
      },
    }),
  );
  return {
    id: schedule.id,
    name,
    facilityId,
    resourceType,
    resourceId: resource!,
    day: asDay(day),
  };
}

/**
 * The slots of a resource on a day, in time order. With `scheduleId`, only
 * the slots of that schedule (other tests' schedules may share the day).
 */
export async function getSlots(
  request: APIRequestContext,
  { resourceType, resourceId }: SchedulableResource,
  day: string | Date,
  {
    facilityId = getFacilityId(),
    scheduleId,
  }: { facilityId?: string; scheduleId?: string } = {},
): Promise<TokenSlot[]> {
  const { results } = await json<{ results: TokenSlot[] }>(
    await request.post(`${facilityUrl(facilityId)}/slots/get_slots_for_day/`, {
      headers: adminApiHeaders(),
      data: {
        resource_type: resourceType,
        resource_id: resourceId,
        day: asDay(day),
      },
    }),
  );
  // The API lists slots in no fixed order (a booked slot's row moves), so
  // sort them by start time.
  const sorted = [...results].sort((a, b) =>
    a.start_datetime.localeCompare(b.start_datetime),
  );
  return scheduleId
    ? sorted.filter((slot) => slot.availability.schedule.id === scheduleId)
    : sorted;
}

/** Books a slot for a patient through the API, as staff. */
export async function bookAppointment(
  request: APIRequestContext,
  slotId: string,
  patientId: string,
  {
    facilityId = getFacilityId(),
    note = "",
    tags = [],
  }: {
    facilityId?: string;
    note?: string;
    /** Tag config ids to set on the appointment. */
    tags?: string[];
  } = {},
): Promise<AppointmentRead> {
  return lockedJson<AppointmentRead>(() =>
    request.post(
      `${facilityUrl(facilityId)}/slots/${slotId}/create_appointment/`,
      {
        headers: adminApiHeaders(),
        data: {
          patient: patientId,
          note,
          tags: tags.map((tag) => ({ tag })),
        },
      },
    ),
  );
}

export interface TestAppointment {
  facilityId: string;
  schedule: CreatedSchedule;
  slot: TokenSlot;
  patientId: string;
  appointment: AppointmentRead;
  /** App path of the appointment's detail page. */
  path: string;
}

/**
 * A new schedule, its first slot, and a new patient booked on it: an
 * appointment no other test touches.
 */
export async function createTestAppointment(
  request: APIRequestContext,
  {
    patientNamePrefix = "Appointment",
    patientId,
    note,
    tags,
    ...schedule
  }: CreateScheduleOptions & {
    patientNamePrefix?: string;
    /** Books an existing patient instead of creating one. */
    patientId?: string;
    note?: string;
    tags?: string[];
  } = {},
): Promise<TestAppointment> {
  const created = await createSchedule(request, schedule);
  const [slot] = await getSlots(request, created, created.day, {
    facilityId: created.facilityId,
    scheduleId: created.id,
  });
  expect(slot, "The new schedule has no slot on its first day").toBeDefined();
  const patient = patientId ?? (await createTestPatient(patientNamePrefix));
  const appointment = await bookAppointment(request, slot.id, patient, {
    facilityId: created.facilityId,
    note,
    tags,
  });
  return {
    facilityId: created.facilityId,
    schedule: created,
    slot,
    patientId: patient,
    appointment,
    path: `/facility/${created.facilityId}/patient/${patient}/appointments/${appointment.id}`,
  };
}

const CANCEL_STATUSES = ["cancelled", "entered_in_error", "rescheduled"];

/**
 * Sets an appointment's status through the API. Cancelled, entered in error
 * and rescheduled go through the cancel endpoint (which frees the slot);
 * every other status is an update that keeps the note unless one is given.
 */
export async function setAppointmentStatus(
  request: APIRequestContext,
  appointmentId: string,
  status: `${AppointmentStatus}`,
  {
    facilityId = getFacilityId(),
    note,
  }: { facilityId?: string; note?: string } = {},
): Promise<AppointmentRead> {
  const url = `${facilityUrl(facilityId)}/appointments/${appointmentId}/`;
  const headers = adminApiHeaders();
  if (CANCEL_STATUSES.includes(status)) {
    return json<AppointmentRead>(
      await request.post(`${url}cancel/`, {
        headers,
        data: { reason: status, ...(note !== undefined ? { note } : {}) },
      }),
    );
  }
  const current =
    note ??
    (await json<AppointmentRead>(await request.get(url, { headers }))).note;
  return json<AppointmentRead>(
    await request.put(url, { headers, data: { status, note: current } }),
  );
}

/** Creates a token category for a resource type through the API. */
export async function createTokenCategory(
  request: APIRequestContext,
  {
    facilityId = getFacilityId(),
    resourceType = "practitioner",
    name = `Category ${faker.string.alphanumeric(8)}`,
    shorthand = faker.string.alpha({ length: 5, casing: "upper" }),
  }: {
    facilityId?: string;
    resourceType?: SchedulableResourceType;
    name?: string;
    /** At most 5 characters: the token number prefix. */
    shorthand?: string;
  } = {},
): Promise<TokenCategoryRead> {
  return json<TokenCategoryRead>(
    await request.post(`${facilityUrl(facilityId)}/token/category/`, {
      headers: adminApiHeaders(),
      data: { name, shorthand, resource_type: resourceType },
    }),
  );
}

/**
 * A token category for the resource type: the facility's oldest one, or a
 * new one when it has none. Not the newest: that may be another test's, which
 * it renames (a token number read before the rename would not match after).
 * Not the default either: other tests set a new default, so two calls could
 * return different categories. With `default: true`, the facility's default
 * for the type, making a new one the default only when the type has none (a
 * facility-wide setting, so an existing default is never replaced).
 */
export async function ensureTokenCategory(
  request: APIRequestContext,
  resourceType: SchedulableResourceType = "practitioner",
  {
    facilityId = getFacilityId(),
    default: isDefault = false,
  }: { facilityId?: string; default?: boolean } = {},
): Promise<TokenCategoryRead> {
  const headers = adminApiHeaders();
  // Newest first.
  const categories = async (query: string) =>
    json<{ count: number; results: TokenCategoryRead[] }>(
      await request.get(
        `${facilityUrl(facilityId)}/token/category/?resource_type=${resourceType}&${query}`,
        { headers },
      ),
    );
  let existing: TokenCategoryRead | undefined;
  if (isDefault) {
    existing = (await categories("default=true&limit=1")).results[0];
  } else {
    const { count } = await categories("limit=1");
    if (count) {
      existing = (await categories(`limit=1&offset=${count - 1}`)).results[0];
    }
  }
  if (existing) return existing;
  const category = await createTokenCategory(request, {
    facilityId,
    resourceType,
  });
  if (!isDefault) return category;
  return json<TokenCategoryRead>(
    await request.post(
      `${facilityUrl(facilityId)}/token/category/${category.id}/set_default/`,
      { headers },
    ),
  );
}

/**
 * Generates the token of a booked appointment. Without `queueId` the token
 * goes in the resource's system-generated queue for the slot's day.
 */
export async function generateToken(
  request: APIRequestContext,
  appointmentId: string,
  categoryId: string,
  {
    facilityId = getFacilityId(),
    note,
    queueId,
  }: { facilityId?: string; note?: string; queueId?: string } = {},
): Promise<TokenRead> {
  return lockedJson<TokenRead>(() =>
    request.post(
      `${facilityUrl(facilityId)}/appointments/${appointmentId}/generate_token/`,
      {
        headers: adminApiHeaders(),
        data: {
          category: categoryId,
          ...(note !== undefined ? { note } : {}),
          ...(queueId ? { queue: queueId } : {}),
        },
      },
    ),
  );
}

/** API url of a token, for reading or updating it. */
export function tokenUrl(token: TokenRead, facilityId = getFacilityId()) {
  return `${facilityUrl(facilityId)}/token/queue/${token.queue.id}/token/${token.id}/`;
}

/**
 * Creates a service point (sub-queue) for a resource. Inactive service points
 * are not offered on the queue board.
 */
export async function createServicePoint(
  request: APIRequestContext,
  { resourceType, resourceId }: SchedulableResource,
  name = `Service point ${faker.string.alphanumeric(6)}`,
  status: "active" | "inactive" = "active",
  { facilityId = getFacilityId() }: { facilityId?: string } = {},
): Promise<TokenSubQueueRead> {
  return json<TokenSubQueueRead>(
    await request.post(`${facilityUrl(facilityId)}/token/sub_queue/`, {
      headers: adminApiHeaders(),
      data: {
        name,
        status,
        resource_type: resourceType,
        resource_id: resourceId,
      },
    }),
  );
}

/**
 * Creates a token queue for a resource on a day. With `primary`, it becomes
 * the day's primary queue.
 */
export async function createQueue(
  request: APIRequestContext,
  { resourceType, resourceId }: SchedulableResource,
  {
    facilityId = getFacilityId(),
    date = new Date(),
    name = `Queue ${faker.string.alphanumeric(6)}`,
    primary = false,
  }: {
    facilityId?: string;
    date?: string | Date;
    name?: string;
    primary?: boolean;
  } = {},
): Promise<TokenQueueRead> {
  const headers = adminApiHeaders();
  const queue = await json<TokenQueueRead>(
    await request.post(`${facilityUrl(facilityId)}/token/queue/`, {
      headers,
      data: {
        name,
        date: asDay(date),
        resource_type: resourceType,
        resource_id: resourceId,
      },
    }),
  );
  if (!primary) return queue;
  return json<TokenQueueRead>(
    await request.post(
      `${facilityUrl(facilityId)}/token/queue/${queue.id}/set_primary/`,
      { headers },
    ),
  );
}

/**
 * Creates a schedule exception (unavailability) for a resource. Defaults to
 * the whole of one day, two days from now. The backend refuses one that
 * covers a booked slot.
 */
export async function createException(
  request: APIRequestContext,
  { resourceType, resourceId }: SchedulableResource,
  {
    facilityId = getFacilityId(),
    reason = `Exception ${faker.string.alphanumeric(6)}`,
    validFrom = addDays(new Date(), 2),
    validTo = validFrom,
    startTime = "00:00",
    endTime = "23:59",
  }: {
    facilityId?: string;
    reason?: string;
    validFrom?: string | Date;
    validTo?: string | Date;
    /** `HH:mm` or `HH:mm:ss`. */
    startTime?: string;
    endTime?: string;
  } = {},
): Promise<ScheduleException> {
  return json<ScheduleException>(
    await request.post(`${facilityUrl(facilityId)}/schedule_exceptions/`, {
      headers: adminApiHeaders(),
      data: {
        reason,
        valid_from: asDay(validFrom),
        valid_to: asDay(validTo),
        start_time: asTime(startTime),
        end_time: asTime(endTime),
        resource_type: resourceType,
        resource_id: resourceId,
      },
    }),
  );
}

/**
 * Creates an active appointment tag (`token_booking`) for the facility. With
 * `parent`, a tag inside that tag group.
 */
export async function createAppointmentTagConfig(
  request: APIRequestContext,
  {
    facilityId = getFacilityId(),
    display = `Appointment tag ${faker.string.alphanumeric(6)}`,
    parent,
    category = "admin",
    description = "E2E appointment tag",
  }: {
    facilityId?: string;
    display?: string;
    parent?: string;
    category?: TagConfig["category"];
    description?: string;
  } = {},
): Promise<TagConfig> {
  return json<TagConfig>(
    await request.post(`${apiBaseUrl()}/api/v1/tag_config/`, {
      headers: adminApiHeaders(),
      data: {
        display,
        description,
        category,
        status: "active",
        resource: "token_booking",
        facility: facilityId,
        ...(parent ? { parent } : {}),
      },
    }),
  );
}

/**
 * Lists a facility publicly so the patient portal offers it, and returns
 * whether it was public before. The fixture facility is shared by every
 * worker: set it public and leave it so (do not flip it back while other
 * specs may book on it); a test about private facilities should create its
 * own with `createFacility` from `tests/helper/facilitySeed.ts`.
 */
export async function makeFacilityPublic(
  request: APIRequestContext,
  facilityId = getFacilityId(),
): Promise<boolean> {
  return setFacilityPublic(request, facilityId, true);
}

/** A random Indian mobile number in E.164, for a patient-portal sign-in. */
export function randomPatientPhone(): string {
  return `+91${faker.helpers.fromRegExp(/[6-9][0-9]{9}/)}`;
}

/**
 * Signs the page in as a patient without the UI: gets a patient token with
 * the test OTP and stores it where the patient portal reads it
 * (`care_patient_token`) before every page load. Use a storage state with no
 * staff sign-in.
 */
export async function signInAsPatientApi(
  page: Page,
  request: APIRequestContext,
  phoneNumber = randomPatientPhone(),
): Promise<{ phoneNumber: string; token: string }> {
  const api = apiBaseUrl();
  await json(
    await request.post(`${api}/api/v1/otp/send/`, {
      data: { phone_number: phoneNumber },
    }),
  );
  const { access } = await json<{ access: string }>(
    await request.post(`${api}/api/v1/otp/login/`, {
      data: { phone_number: phoneNumber, otp: PATIENT_TEST_OTP },
    }),
  );
  await page.addInitScript(
    ({ token, phone }) => {
      localStorage.setItem(
        "care_patient_token",
        JSON.stringify({
          token,
          phoneNumber: phone,
          createdAt: new Date().toISOString(),
        }),
      );
    },
    { token: access, phone: phoneNumber },
  );
  return { phoneNumber, token: access };
}

/**
 * Signs in as a patient through the Patient sign-in tab of `/login`: phone
 * number, Send code, then the test OTP. Ends on the patient home page.
 */
export async function signInAsPatientUi(
  page: Page,
  phoneNumber = randomPatientPhone(),
): Promise<string> {
  await page.goto("/login?mode=patient");
  await page.getByRole("textbox", { name: "Phone Number" }).fill(phoneNumber);
  await page.getByRole("button", { name: "Send code", exact: true }).click();
  await expect(page.getByText("Enter the code", { exact: true })).toBeVisible();
  await page
    .getByRole("textbox", { name: `${PATIENT_TEST_OTP.length}-digit code` })
    .fill(PATIENT_TEST_OTP);
  await page
    .getByRole("button", { name: "Verify & sign in", exact: true })
    .click();
  await expect(page).toHaveURL(/\/patient\/home/);
  return phoneNumber;
}
