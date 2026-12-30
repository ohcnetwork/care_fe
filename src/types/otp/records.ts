import { Code } from "@/types/base/code/code";
import { Interpretation } from "@/types/base/qualifiedRange/qualifiedRange";
import { DiagnosticReportStatus } from "@/types/emr/diagnosticReport/diagnosticReport";
import {
  MedicationRequestDosageInstruction,
  MedicationRequestIntent,
  MedicationRequestStatus,
} from "@/types/emr/medicationRequest/medicationRequest";
import {
  ObservationComponent,
  ObservationReferenceRange,
  ObservationStatus,
  QuestionnaireSubmitResultValue,
} from "@/types/emr/observation/observation";
import { PrescriptionStatus } from "@/types/emr/prescription/prescription";

export interface PublicObservation {
  id: string;
  status: ObservationStatus;
  main_code: Code | null;
  effective_datetime: string | null;
  value_type: string;
  value: QuestionnaireSubmitResultValue;
  interpretation: Interpretation | string | null;
  reference_range: ObservationReferenceRange[];
  component: ObservationComponent[];
}

export interface PublicDiagnosticReport {
  id: string;
  encounter_id: string;
  status: DiagnosticReportStatus;
  category: Code | null;
  code: Code | null;
  created_date: string;
  modified_date: string;
}

export interface PublicDiagnosticReportRetrieve extends PublicDiagnosticReport {
  conclusion: string | null;
  observations: PublicObservation[];
}

export interface PublicPrescribedMedication {
  id: string;
  status: MedicationRequestStatus | null;
  intent: MedicationRequestIntent | null;
  do_not_perform: boolean;
  medication: Code | null;
  requested_product: { name: string } | null;
  dosage_instruction: MedicationRequestDosageInstruction[];
  authored_on: string | null;
}

export interface PublicMedicationPrescription {
  id: string;
  encounter_id: string;
  status: PrescriptionStatus | null;
  name: string | null;
  created_date: string;
  modified_date: string;
}

export interface PublicMedicationPrescriptionRetrieve extends PublicMedicationPrescription {
  medications: PublicPrescribedMedication[];
}
