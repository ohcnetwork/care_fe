import { retryOnCreateLock } from "tests/helper/createLock";
import { adminApiHeaders, apiBaseUrl } from "tests/helper/questionnaireV2";
import { apiRequest } from "tests/helper/roleUser";

interface TestEncounterOptions {
  status?: string;
  encounterClass?: string;
  period?: { start: string; end?: string };
  organizations?: string[];
  /** Links the encounter to this appointment, as Start Consultation does. */
  appointment?: string;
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
  // The backend creates one encounter at a time per facility.
  const { id } = await retryOnCreateLock(() =>
    apiRequest<{ id: string }>("/api/v1/encounter/", {
      body: {
        patient: patientId,
        facility: facilityId,
        status,
        encounter_class: encounterClass,
        period,
        priority: "routine",
        organizations,
        ...(appointment && { appointment }),
      },
    }),
  );
  return id;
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
