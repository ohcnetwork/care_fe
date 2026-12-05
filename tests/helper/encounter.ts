import { setTimeout as delay } from "node:timers/promises";
import { adminApiHeaders, apiBaseUrl } from "tests/helper/questionnaireV2";

interface TestEncounterOptions {
  status?: string;
  encounterClass?: string;
  period?: { start: string; end?: string };
  organizations?: string[];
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
    // The backend serializes encounter creation per facility with a lock
    // (the rejected create is rolled back), so retry only that rejection.
    if (
      attempt >= 4 ||
      response.status !== 400 ||
      !error.includes("Encounter creation failed, try again after a while")
    ) {
      throw new Error(
        `Failed to create test encounter: ${response.status} — ${error}`,
      );
    }
    await delay(250 * (attempt + 1));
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
