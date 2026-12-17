import { faker } from "@faker-js/faker";
import { apiList, apiRequest } from "tests/helper/api";
import type { SeededMedicine } from "tests/helper/inventory";
import { getFacilityId } from "tests/support/facilityId";

/**
 * API seeding helpers for medication specs: orders (medication requests with
 * their prescription), administrations and statements. All calls run as the
 * admin user of `tests/.auth/user.json`.
 */

export interface Coding {
  system?: string;
  code: string;
  display: string;
}

const SNOMED = "http://snomed.info/sct";
const UCUM = "http://unitsofmeasure.org";
const GTS_ABBREVIATION =
  "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation";

/** One tablet: the default dose of {@link prescribeViaApi}. */
export const TABLET: Coding = {
  system: UCUM,
  code: "{tbl}",
  display: "tablets",
};

/**
 * Frequencies an order can use, with the timing the app sends for them
 * (see `src/types/emr/medicationRequest/medicationRequest.ts`).
 */
export const FREQUENCIES = {
  QD: { display: "Once a day", frequency: 1, period: "1", period_unit: "d" },
  BID: {
    display: "Two times a day",
    frequency: 2,
    period: "1",
    period_unit: "d",
  },
  TID: {
    display: "Three times a day",
    frequency: 3,
    period: "1",
    period_unit: "d",
  },
  QID: {
    display: "Four times a day",
    frequency: 4,
    period: "1",
    period_unit: "d",
  },
} as const;

export type FrequencyCode = keyof typeof FREQUENCIES;

/** How long an order runs: a duration or a fixed period of dates. */
export interface Bounds {
  bounds_duration?: { value: string; unit: string };
  bounds_period?: { start: string; end?: string };
}

export type MedicationRequestStatus =
  | "active"
  | "on_hold"
  | "ended"
  | "stopped"
  | "completed"
  | "cancelled"
  | "entered_in_error"
  | "draft"
  | "unknown";

/** What to order; see {@link prescribeViaApi}. */
export interface OrderOptions {
  /** A product knowledge id (the order's `requested_product`), e.g. from {@link findMedicationProduct}. */
  productId?: string;
  /** A coded medicine (SNOMED unless `system` is given), used when there is no product. */
  medication?: Coding;
  /** Default "active". */
  status?: MedicationRequestStatus;
  /** E.g. "altchoice"; only for stopped/ended orders. */
  statusReason?: string;
  /** Default "inpatient". */
  category?: "inpatient" | "outpatient" | "community" | "discharge";
  /** Default "routine". */
  priority?: "routine" | "urgent" | "asap" | "stat";
  /** Default "order". */
  intent?: string;
  /** ISO date-time; default now. */
  authoredOn?: string;
  /** User id of the prescriber; the backend leaves it empty by default. */
  requester?: string;
  note?: string;
  /** Default "QD". As-needed orders send the timing without a frequency code. */
  frequency?: FrequencyCode;
  /** An as-needed (PRN) order. */
  asNeeded?: boolean;
  /** The dose per administration; default 1 tablet. */
  dose?: { value: string; unit?: Coding };
  /** How long the order runs; default 1 day. The backend requires one. */
  bounds?: Bounds;
  /**
   * Replaces the single dosage instruction built from `frequency`,
   * `asNeeded`, `dose` and `bounds`, e.g. for several dose levels.
   */
  dosageInstruction?: Record<string, unknown>[];
  /** Fields of the new prescription the order is created in; one per order. */
  prescription?: { alternateIdentifier?: string; name?: string; note?: string };
}

export interface PrescribeOptions extends OrderOptions {
  patientId: string;
  encounterId: string;
}

export interface PrescribedOrder {
  /** The medication request (order) id. */
  id: string;
  /** The id of the prescription created for it. */
  prescriptionId: string;
}

/** The dosage instruction an order sends, built from its {@link OrderOptions}. */
export function dosageInstruction(opts: OrderOptions) {
  if (opts.dosageInstruction) return opts.dosageInstruction;
  const code = opts.frequency ?? "QD";
  const { display, ...repeat } = FREQUENCIES[code];
  return [
    {
      as_needed_boolean: opts.asNeeded ?? false,
      timing: {
        ...(!opts.asNeeded && {
          code: {
            system: GTS_ABBREVIATION,
            code,
            display,
          },
        }),
        repeat: {
          ...repeat,
          ...(opts.bounds ?? { bounds_duration: { value: "1", unit: "d" } }),
        },
      },
      dose_and_rate: {
        type: "ordered",
        dose_quantity: {
          value: opts.dose?.value ?? "1",
          unit: opts.dose?.unit ?? TABLET,
        },
      },
    },
  ];
}

/**
 * Prescribes one order in a new prescription of the encounter, as saving
 * the Medication Request form does, and returns the order and prescription
 * ids. Give either `productId` (a product the pharmacy can bill) or a coded
 * `medication`. Defaults: active inpatient routine order, authored now,
 * 1 tablet once a day for 1 day, so the pharmacy bills 1 unit of a product.
 */
export async function prescribeViaApi(
  opts: PrescribeOptions,
): Promise<PrescribedOrder> {
  if (!opts.productId === !opts.medication) {
    throw new Error("prescribeViaApi needs either productId or medication");
  }
  const [created] = await apiRequest<
    { id: string; prescription: { id: string } }[]
  >("POST", `/api/v1/patient/${opts.patientId}/medication/request/upsert/`, {
    datapoints: [
      {
        status: opts.status ?? "active",
        status_reason: opts.statusReason,
        intent: opts.intent ?? "order",
        category: opts.category ?? "inpatient",
        priority: opts.priority ?? "routine",
        do_not_perform: false,
        ...(opts.productId
          ? { requested_product: opts.productId }
          : { medication: { system: SNOMED, ...opts.medication } }),
        authored_on: opts.authoredOn ?? new Date().toISOString(),
        encounter: opts.encounterId,
        requester: opts.requester,
        note: opts.note,
        dosage_instruction: dosageInstruction(opts),
        create_prescription: {
          alternate_identifier:
            opts.prescription?.alternateIdentifier ??
            `E2E-${faker.string.alphanumeric(12)}`,
          name: opts.prescription?.name,
          note: opts.prescription?.note,
        },
      },
    ],
  });
  return { id: created.id, prescriptionId: created.prescription.id };
}

export interface MedicationProduct {
  /** Product knowledge id, for {@link prescribeViaApi} `productId`. */
  id: string;
  name: string;
  slug: string;
}

/**
 * Finds an Active medication product knowledge of the facility (including
 * instance-level ones) by its exact name, e.g. the fixture "Paracetamol",
 * "Ibuprofen" or "Amoxicillin". Without a name, returns the first one.
 */
export async function findMedicationProduct(
  name?: string,
  facilityId = getFacilityId(),
): Promise<MedicationProduct> {
  const params = new URLSearchParams({
    facility: facilityId,
    include_instance: "true",
    product_type: "medication",
    status: "active",
    limit: "100",
  });
  if (name) params.set("name", name);
  const products = await apiList<MedicationProduct>(
    `/api/v1/product_knowledge/?${params}`,
  );
  const product = name ? products.find((p) => p.name === name) : products[0];
  if (!product) {
    throw new Error(`No medication product${name ? ` named "${name}"` : ""}`);
  }
  return product;
}

/**
 * A medicine the fixtures stock in the Pharmacy (`SEEDED_MEDICINES`), found by
 * its search term and exact name, which differ between fixture sets.
 */
export async function findSeededMedicine(
  medicine: SeededMedicine,
  facilityId = getFacilityId(),
): Promise<MedicationProduct> {
  const params = new URLSearchParams({
    facility: facilityId,
    include_instance: "true",
    product_type: "medication",
    status: "active",
    limit: "100",
    name: medicine.search,
  });
  const products = await apiList<MedicationProduct>(
    `/api/v1/product_knowledge/?${params}`,
  );
  const product = products.find((p) => medicine.name.test(p.name));
  if (!product)
    throw new Error(`No medication product matching ${medicine.name}`);
  return product;
}

export type MedicationAdministrationStatus =
  | "completed"
  | "not_done"
  | "entered_in_error"
  | "stopped"
  | "in_progress"
  | "on_hold"
  | "unknown"
  | "cancelled";

/**
 * Records a dose of an order, as the Administer dialog does: the medicine or
 * product and the dose come from the order's first dosage instruction.
 * Defaults: Completed, started and ended now. Returns the administration id.
 */
export async function administerViaApi(opts: {
  patientId: string;
  encounterId: string;
  /** The order (medication request) id. */
  requestId: string;
  status?: MedicationAdministrationStatus;
  /** ISO date-time; default now. */
  start?: string;
  /** ISO date-time; default `start` for a Completed dose, none otherwise. */
  end?: string;
  note?: string;
}): Promise<{ id: string }> {
  const order = await apiRequest<{
    medication?: Coding | null;
    requested_product?: { id: string } | null;
    dosage_instruction: {
      site?: Coding;
      route?: Coding;
      method?: Coding;
      dose_and_rate?: { dose_quantity?: { value: string; unit: Coding } };
    }[];
  }>(
    "GET",
    `/api/v1/patient/${opts.patientId}/medication/request/${opts.requestId}/`,
  );
  const status = opts.status ?? "completed";
  const start = opts.start ?? new Date().toISOString();
  const instruction = order.dosage_instruction[0];
  const [created] = await apiRequest<{ id: string }[]>(
    "POST",
    `/api/v1/patient/${opts.patientId}/medication/administration/upsert/`,
    {
      datapoints: [
        {
          request: opts.requestId,
          encounter: opts.encounterId,
          ...(order.medication?.code && { medication: order.medication }),
          ...(order.requested_product && {
            administered_product: order.requested_product.id,
          }),
          status,
          occurrence_period_start: start,
          occurrence_period_end:
            opts.end ?? (status === "completed" ? start : undefined),
          note: opts.note ?? "",
          dosage: {
            site: instruction?.site,
            route: instruction?.route,
            method: instruction?.method,
            dose: instruction?.dose_and_rate?.dose_quantity,
          },
        },
      ],
    },
  );
  return { id: created.id };
}

export type MedicationStatementStatus =
  | "active"
  | "on_hold"
  | "completed"
  | "stopped"
  | "unknown"
  | "entered_in_error"
  | "not_taken"
  | "intended";

/**
 * Records a medication statement (a medicine the patient reports taking) in
 * the encounter and returns its id. Defaults: Active, reported by the
 * patient, no dates.
 */
export async function createStatementViaApi(opts: {
  patientId: string;
  encounterId: string;
  /** A coded medicine; SNOMED unless `system` is given. */
  medication: Coding;
  status?: MedicationStatementStatus;
  dosageText?: string;
  effectivePeriod?: { start?: string; end?: string };
  informationSource?: "patient" | "practitioner" | "related_person";
  reason?: string;
  note?: string;
}): Promise<{ id: string }> {
  const [created] = await apiRequest<{ id: string }[]>(
    "POST",
    `/api/v1/patient/${opts.patientId}/medication/statement/upsert/`,
    {
      datapoints: [
        {
          encounter: opts.encounterId,
          medication: { system: SNOMED, ...opts.medication },
          status: opts.status ?? "active",
          dosage_text: opts.dosageText,
          effective_period: opts.effectivePeriod,
          information_source: opts.informationSource ?? "patient",
          reason: opts.reason,
          note: opts.note,
        },
      ],
    },
  );
  return { id: created.id };
}
