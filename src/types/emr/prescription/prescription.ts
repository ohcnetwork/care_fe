import { EncounterRead } from "@/types/emr/encounter/encounter";
import { MedicationRequestRead } from "@/types/emr/medicationRequest/medicationRequest";
import { TagConfig } from "@/types/emr/tagConfig/tagConfig";
import { UserReadMinimal } from "@/types/user/user";

export interface Prescription {
  id: string;
  name?: string;
  note?: string;
  status: PrescriptionStatus;
}

export enum PrescriptionStatus {
  // Prescription awaiting dispense
  active = "active",
  // The order moved to dispense state
  completed = "completed",
  // The order was cancelled
  cancelled = "cancelled",
}

/**
 * Prescriptions that were withdrawn. The server also has `entered_in_error`,
 * which {@link PrescriptionStatus} does not list.
 */
export const VOIDED_PRESCRIPTION_STATUSES: readonly string[] = [
  PrescriptionStatus.cancelled,
  "entered_in_error",
];

export interface PrescriptionCreate extends Omit<Prescription, "id"> {
  alternate_identifier: string;
}

export interface PrescriptionList extends Prescription {
  prescribed_by: UserReadMinimal;
  encounter: EncounterRead;
  created_date: string;
  tags: TagConfig[];
}

export interface PrescriptionRead extends Prescription {
  prescribed_by: UserReadMinimal;
  encounter: EncounterRead;
  created_date: string;
  medications: MedicationRequestRead[];
  tags?: TagConfig[];
}

export const PRESCRIPTION_STATUS_STYLES = {
  active: "green",
  completed: "blue",
  cancelled: "destructive",
} as const satisfies Record<PrescriptionStatus, string>;

export interface PrescriptionGroup {
  requests: MedicationRequestRead[];
  prescription: PrescriptionRead;
}
// GroupedPrescription
export interface GroupedPrescription {
  [key: string]: PrescriptionGroup;
}

export interface PrescriptionSummary extends PrescriptionList {
  tags: TagConfig[];
}
