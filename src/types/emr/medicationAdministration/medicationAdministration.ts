import { Code } from "@/types/base/code/code";
import {
  DosageQuantity,
  MedicationCategory,
} from "@/types/emr/medicationRequest/medicationRequest";
import { ProductKnowledgeBase } from "@/types/inventory/productKnowledge/productKnowledge";
import { Quantity } from "@/types/questionnaire/quantity";
import { UserReadMinimal } from "@/types/user/user";

export const MEDICATION_ADMINISTRATION_STATUS = [
  "completed",
  "not_done",
  "entered_in_error",
  "stopped",
  "in_progress",
  "on_hold",
  "cancelled",
] as const;

export type MedicationAdministrationStatus =
  (typeof MEDICATION_ADMINISTRATION_STATUS)[number];

/**
 * Records in which the patient received none of the dose: refused or withheld,
 * recorded by mistake, or cancelled before it started.
 */
const NOT_GIVEN_STATUSES: readonly MedicationAdministrationStatus[] = [
  "not_done",
  "entered_in_error",
  "cancelled",
];

export function isMedicationGiven(
  administration: Pick<MedicationAdministration, "status">,
): boolean {
  return !NOT_GIVEN_STATUSES.includes(administration.status);
}

/** The newest record of a dose that the patient received, if there is one. */
export function latestGivenAdministration<
  T extends Pick<
    MedicationAdministration,
    "status" | "occurrence_period_start"
  >,
>(administrations: T[]): T | undefined {
  return administrations
    .filter(isMedicationGiven)
    .reduce<T | undefined>(
      (latest, current) =>
        !latest ||
        new Date(current.occurrence_period_start) >
          new Date(latest.occurrence_period_start)
          ? current
          : latest,
      undefined,
    );
}

export interface MedicationAdministration {
  readonly id?: string;
  status: MedicationAdministrationStatus;
  status_reason?: Code;
  category?: MedicationCategory;

  medication?: Code;
  administered_product?: string;

  authored_on?: string; // datetime
  occurrence_period_start: string; // datetime
  occurrence_period_end?: string; // datetime
  recorded?: string; // datetime

  encounter: string; // uuid
  request: string; // uuid

  performer?: {
    actor: string; // uuid
    function: "performer" | "verifier" | "witness";
  }[];
  dosage?: {
    text?: string;
    site?: Code;
    route?: Code;
    method?: Code;
    dose?: DosageQuantity;
    rate?: Quantity;
  };

  note?: string;

  created_by?: UserReadMinimal;
  updated_by?: UserReadMinimal;
}

export interface MedicationAdministrationRequest {
  id?: string;
  encounter: string;
  request: string;
  status: MedicationAdministrationStatus;
  status_reason?: Code;
  medication?: Code;
  administered_product?: string;
  occurrence_period_start: string;
  occurrence_period_end?: string;
  recorded?: string;
  note?: string;
  dosage?: {
    text?: string;
    site?: Code;
    route?: Code;
    method?: Code;
    dose?: DosageQuantity;
    rate?: Quantity;
  };
}

export interface MedicationAdministrationRead {
  id: string;
  status: MedicationAdministrationStatus;
  status_reason?: Code;
  medication?: Code;
  administered_product?: ProductKnowledgeBase;
  occurrence_period_start: string;
  occurrence_period_end?: string;
  recorded?: string;
  encounter: string;
  request: string;
  note?: string;
  dosage?: {
    text?: string;
    site?: Code;
    route?: Code;
    method?: Code;
    dose?: DosageQuantity;
    rate?: Quantity;
  };
  created_by: UserReadMinimal;
  updated_by: UserReadMinimal;
}
