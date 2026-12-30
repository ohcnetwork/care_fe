import { Code } from "@/types/base/code/code";
import { ApplyChargeItemDefinitionRequest } from "@/types/billing/chargeItem/chargeItem";
import { AllergyIntoleranceRequest } from "@/types/emr/allergyIntolerance/allergyIntolerance";
import { DiagnosisRequest } from "@/types/emr/diagnosis/diagnosis";
import { EncounterEdit } from "@/types/emr/encounter/encounter";
import { MedicationRequestCreate } from "@/types/emr/medicationRequest/medicationRequest";
import { MedicationStatementRequest } from "@/types/emr/medicationStatement";
import { ProcedureRequest } from "@/types/emr/procedure/procedure";
import { CreateReferralQuestion } from "@/types/emr/referral/referral";
import { ServiceRequestApplyActivityDefinitionForm } from "@/types/emr/serviceRequest/serviceRequest";
import { SymptomRequest } from "@/types/emr/symptom/symptom";
import { FileUploadQuestion } from "@/types/files/file";
import { StructuredTypeValue } from "@/types/questionnaire/structured";
import { CreateAppointmentQuestion } from "@/types/scheduling/schedule";

/**
 * A short hand for defining response value types
 */
type RV<T extends string, V> = {
  coding?: Code;
  unit?: Code;
  type: T;
  value?: V;
};

export type ResponseValue =
  | RV<"string", string | undefined>
  | RV<"number", number | string | undefined>
  | RV<"boolean", boolean | undefined>
  | RV<"dateTime", Date | undefined>
  | RV<"date", Date | undefined>
  | RV<"quantity", number | undefined>
  | RV<"allergy_intolerance", AllergyIntoleranceRequest[]>
  | RV<"medication_request", MedicationRequestCreate[]>
  | RV<"medication_statement", MedicationStatementRequest[]>
  | RV<"symptom", SymptomRequest[]>
  | RV<"diagnosis", DiagnosisRequest[]>
  | RV<"procedure", ProcedureRequest[]>
  | RV<"encounter", EncounterEdit[]>
  | RV<"appointment", CreateAppointmentQuestion[]>
  | RV<"time_of_death", string[]>
  | RV<"files", FileUploadQuestion[]>
  | RV<"time", string | undefined>
  | RV<"charge_item", ApplyChargeItemDefinitionRequest[]>
  | RV<"service_request", ServiceRequestApplyActivityDefinitionForm[]>
  | RV<"referral", CreateReferralQuestion[]>;

export interface QuestionnaireResponse {
  question_id: string;
  structured_type: StructuredTypeValue | null;
  link_id: string;
  values: ResponseValue[];
  /** Repeating group instances; child question IDs repeat within each row. */
  sub_results?: QuestionnaireResponse[][];
  /** Last server-prefilled values. Draft-only baseline used to distinguish
   * clinician edits and reconcile them with freshly fetched records. */
  draft_context?: ResponseValue[];
  note?: string;
  taken_at?: string;
  body_site?: Code;
  method?: Code;
}

export interface ResponsePathEntry {
  questionId: string;
  rowIndex: number;
}

export type ResponsePath = readonly ResponsePathEntry[];
