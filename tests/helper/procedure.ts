import { adminApiHeaders, apiBaseUrl } from "./questionnaireV2";

/** Procedure seeding and reads through the API, as the admin superuser. */

const SNOMED = "http://snomed.info/sct";

export interface ProcedureCoding {
  /** Defaults to SNOMED CT. */
  system?: string;
  code: string;
  display: string;
}

export interface ProcedureRecord {
  id: string;
  status: string;
  status_reason?: { code: string; display: string } | null;
  outcome: string | null;
  note: string | null;
  code: { code: string; display: string };
  occurrence: {
    occurrence_string?: string | null;
    occurrence_datetime?: string | null;
    occurrence_period?: { start?: string; end?: string } | null;
  };
  body_site: { display: string }[];
  encounter?: string;
  created_date?: string;
}

export interface ProcedureSeed {
  /** A code from the procedure value set, e.g. `{ code: "73761001", display: "Colonoscopy" }`. */
  code: ProcedureCoding;
  status?:
    "completed" | "not_done" | "stopped" | "entered_in_error" | "unknown";
  /** A code from the procedure status reason value set. */
  statusReason?: ProcedureCoding;
  outcome?: "successful" | "unsuccessful" | "partially_successful";
  /**
   * When it happened: one of a description (`occurrence_string`), a
   * date-time or a period, none in the future. Omitted by default.
   */
  occurrence?: {
    occurrence_string?: string;
    occurrence_datetime?: string;
    occurrence_period?: { start: string; end?: string };
  };
  note?: string;
}

const coding = ({ system = SNOMED, code, display }: ProcedureCoding) => ({
  system,
  code,
  display,
});

/**
 * Records procedures on an encounter in one upsert (the call the procedure
 * form makes) and returns them in the given order. `status` defaults to
 * completed.
 */
export async function seedProcedures(
  patientId: string,
  encounterId: string,
  procedures: ProcedureSeed[],
): Promise<ProcedureRecord[]> {
  const res = await fetch(
    `${apiBaseUrl()}/api/v1/patient/${patientId}/procedure/upsert/`,
    {
      method: "POST",
      headers: adminApiHeaders(),
      body: JSON.stringify({
        datapoints: procedures.map(
          ({
            code,
            status = "completed",
            statusReason,
            outcome,
            occurrence,
            note,
          }) => ({
            encounter: encounterId,
            status,
            code: coding(code),
            ...(statusReason ? { status_reason: coding(statusReason) } : {}),
            ...(outcome ? { outcome } : {}),
            ...(occurrence ? { occurrence } : {}),
            ...(note !== undefined ? { note } : {}),
          }),
        ),
      }),
    },
  );
  if (!res.ok) {
    throw new Error(
      `Failed to seed procedures: ${res.status} — ${await res.text()}`,
    );
  }
  return (await res.json()) as ProcedureRecord[];
}

/**
 * A patient's procedures (up to 100), optionally only those of one
 * encounter.
 */
export async function listProcedures(
  patientId: string,
  encounterId?: string,
): Promise<ProcedureRecord[]> {
  const search = new URLSearchParams({ limit: "100" });
  if (encounterId) search.set("encounter", encounterId);
  const res = await fetch(
    `${apiBaseUrl()}/api/v1/patient/${patientId}/procedure/?${search}`,
    { headers: adminApiHeaders() },
  );
  if (!res.ok) throw new Error(`Failed to list procedures: ${res.status}`);
  return ((await res.json()) as { results: ProcedureRecord[] }).results;
}
