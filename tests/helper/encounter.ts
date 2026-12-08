import { setTimeout as delay } from "node:timers/promises";
import { adminApiHeaders, apiBaseUrl } from "tests/helper/questionnaireV2";

interface TestEncounterOptions {
  status?: string;
  encounterClass?: string;
  period?: { start: string; end?: string };
  organizations?: string[];
  /** Links the encounter to this appointment, as Start Consultation does. */
  appointment?: string;
}

/**
 * How long to wait before retrying an encounter create that met the
 * facility's create lock, or `undefined` once the retries are used up. The
 * backend creates one encounter at a time per facility and rejects (and
 * rolls back) a create that arrives meanwhile. With several workers creating
 * at once on a loaded backend, a few quick retries are not enough: the waits
 * double up to 4 s, with jitter so that the workers spread out, for about
 * 20 s in all.
 */
function encounterLockRetryDelay(attempt: number): number | undefined {
  if (attempt >= 8) return undefined;
  return Math.min(250 * 2 ** attempt, 4000) + Math.random() * 250;
}

/**
 * Creates an encounter through the API and returns its id. Defaults to an
 * in-progress ambulatory encounter starting now.
 */
export async function createTestEncounter(
  facilityId: string,
  patientId: string,
  {
    status = "in_progress",
    encounterClass = "amb",
    period = { start: new Date().toISOString() },
    organizations = [],
    appointment,
  }: TestEncounterOptions = {},
): Promise<string> {
  const headers = adminApiHeaders();
  const body = JSON.stringify({
    patient: patientId,
    facility: facilityId,
    status,
    encounter_class: encounterClass,
    period,
    priority: "routine",
    organizations,
    ...(appointment && { appointment }),
  });
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(`${apiBaseUrl()}/api/v1/encounter/`, {
      method: "POST",
      headers,
      body,
    });
    if (response.ok) {
      return ((await response.json()) as { id: string }).id;
    }
    const error = await response.text();
    // Retry only the facility lock's rejection.
    const wait = encounterLockRetryDelay(attempt);
    if (
      wait === undefined ||
      response.status !== 400 ||
      !error.includes("Encounter creation failed, try again after a while")
    ) {
      throw new Error(
        `Failed to create test encounter: ${response.status} — ${error}`,
      );
    }
    await delay(wait);
  }
}

/** Encounter statuses, as the API takes them. */
export type EncounterStatus =
  | "planned"
  | "in_progress"
  | "on_hold"
  | "discharged"
  | "completed"
  | "cancelled"
  | "discontinued"
  | "entered_in_error"
  | "unknown";

/** Statuses that end an encounter; the app treats it as closed and read-only. */
const CLOSING_STATUSES: EncounterStatus[] = [
  "discharged",
  "completed",
  "cancelled",
  "discontinued",
  "entered_in_error",
];

/**
 * Changes an encounter's status through the API (PUT), as the admin,
 * keeping its other fields. A closing status also sets the period end to now
 * unless the encounter already has one, as "Mark as complete" does. Pass
 * `period` to set the period yourself. Returns the updated encounter.
 */
export async function setEncounterStatus(
  encounterId: string,
  status: EncounterStatus,
  { period }: { period?: { start?: string; end?: string } } = {},
): Promise<Record<string, unknown>> {
  const headers = adminApiHeaders();
  const url = `${apiBaseUrl()}/api/v1/encounter/${encounterId}/`;
  const current = await fetch(url, { headers });
  if (!current.ok) {
    throw new Error(
      `Failed to read encounter ${encounterId}: ${current.status} — ${await current.text()}`,
    );
  }
  const encounter = (await current.json()) as {
    period?: { start?: string; end?: string };
  } & Record<string, unknown>;
  const end =
    encounter.period?.end ??
    (CLOSING_STATUSES.includes(status) ? new Date().toISOString() : undefined);
  const response = await fetch(url, {
    method: "PUT",
    headers,
    body: JSON.stringify({
      ...encounter,
      status,
      period: period ?? { ...encounter.period, ...(end && { end }) },
    }),
  });
  if (!response.ok) {
    throw new Error(
      `Failed to set encounter ${encounterId} to ${status}: ${response.status} — ${await response.text()}`,
    );
  }
  return (await response.json()) as Record<string, unknown>;
}
