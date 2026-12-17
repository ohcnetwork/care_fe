import {
  ReferralResourceType,
  ResolvedReferralResource,
} from "@/types/emr/referral/referralResource";
import { UserReadMinimal } from "@/types/user/user";

export const DETECTED_ISSUE_STATUSES = [
  "draft",
  "active",
  "inactive",
  "not_done",
  "entered_in_error",
] as const;
export type DetectedIssueStatus = (typeof DETECTED_ISSUE_STATUSES)[number];

/** Issues that still need a clinician's attention. */
export const DETECTED_ISSUE_OPEN_STATUSES = [
  "active",
  "draft",
] as const satisfies readonly DetectedIssueStatus[];

/** Issues kept only as history. */
export const DETECTED_ISSUE_CLOSED_STATUSES = [
  "inactive",
  "not_done",
  "entered_in_error",
] as const satisfies readonly DetectedIssueStatus[];

export function isOpenDetectedIssue(status: DetectedIssueStatus) {
  return (DETECTED_ISSUE_OPEN_STATUSES as readonly string[]).includes(status);
}

/** Ordered from the most to the least severe. */
export const DETECTED_ISSUE_SEVERITIES = ["high", "moderate", "low"] as const;
export type DetectedIssueSeverity = (typeof DETECTED_ISSUE_SEVERITIES)[number];

/**
 * The FHIR detected issue categories (v3-ActCode) the backend accepts. The
 * picker lists them in this order: interactions, reactions, patient factors,
 * therapy, dosage, timing, supply, then the rest.
 */
export const DETECTED_ISSUE_CATEGORIES = [
  "DRG",
  "FOOD",
  "TPROD",
  "NHP",
  "NONRX",
  "ALGY",
  "INT",
  "REACT",
  "CREACT",
  "RREACT",
  "RALG",
  "RAR",
  "RINT",
  "PREVINEF",
  "OBSA",
  "COND",
  "PREG",
  "LACT",
  "AGE",
  "PEALRT",
  "ADALRT",
  "GEALRT",
  "HGHT",
  "WGHT",
  "GEND",
  "GEN",
  "LAB",
  "DUPTHPY",
  "DUPTHPCLS",
  "DUPTHPGEN",
  "COMPLY",
  "DACT",
  "ABUSE",
  "FRAUD",
  "PLYDOC",
  "PLYPHRM",
  "DOSE",
  "DOSECOND",
  "DOSEH",
  "DOSEHIND",
  "DOSEHINDA",
  "DOSEHINDSA",
  "DOSEHINDW",
  "DOSEL",
  "DOSELIND",
  "DOSELINDA",
  "DOSELINDSA",
  "DOSELINDW",
  "DOSEDUR",
  "DOSEDURH",
  "DOSEDURHIND",
  "DOSEDURL",
  "DOSEDURLIND",
  "DOSEIVL",
  "DOSEIVLIND",
  "MDOSE",
  "TIME",
  "ALRTSTRTLATE",
  "ALRTENDLATE",
  "STRTLATE",
  "ENDLATE",
  "TIMING",
  "INTERVAL",
  "MINFREQ",
  "ALLDONE",
  "FULFIL",
  "NOTACTN",
  "NOTEQUIV",
  "NOTEQUIVGEN",
  "NOTEQUIVTHER",
  "HELD",
  "TOOLATE",
  "TOOSOON",
  "HISTORIC",
  "PATPREF",
  "PATPREFALT",
  "CAREGAP",
  "CODINGGAP",
] as const;
export type DetectedIssueCategory = (typeof DETECTED_ISSUE_CATEGORIES)[number];

/**
 * Detected issues link clinical records through the registry of referrals.
 * Appointments and other referrals are not records of an issue.
 */
export type DetectedIssueResourceType = Exclude<
  ReferralResourceType,
  "appointment" | "referral"
>;
export type ResolvedDetectedIssueResource = Extract<
  ResolvedReferralResource,
  { resource_type: DetectedIssueResourceType }
>;

/**
 * The record types the link picker offers, the most likely first: most issue
 * categories are about medication orders. Records that need a parent
 * (specimens, files) or another facility's data stay out of the first version;
 * the detail view still renders them when another system links them.
 */
export const DETECTED_ISSUE_LINKABLE_RESOURCE_TYPES = [
  "medication_request",
  "allergy_intolerance",
  "condition",
  "observation",
  "service_request",
  "diagnostic_report",
  "immunization",
  "questionnaire_response",
] as const satisfies readonly DetectedIssueResourceType[];
export type DetectedIssueLinkableResourceType =
  (typeof DETECTED_ISSUE_LINKABLE_RESOURCE_TYPES)[number];

export interface DetectedIssueResourceCreate {
  resource_type: DetectedIssueResourceType;
  resource_id: string;
  metadata?: Record<string, unknown>;
}

export interface DetectedIssueResource extends DetectedIssueResourceCreate {
  id: string;
  detected_issue: string;
  metadata: Record<string, unknown>;
  created_date: string;
  modified_date: string;
  created_by: UserReadMinimal | null;
  updated_by: UserReadMinimal | null;
}

export type DetectedIssueMitigationStatus = "active" | "entered_in_error";

export interface DetectedIssueMitigation {
  id: string;
  detected_issue: string;
  note: string;
  status: DetectedIssueMitigationStatus;
  entered_in_error_by: UserReadMinimal | null;
  entered_in_error_at: string | null;
  created_date: string;
  modified_date: string;
  created_by: UserReadMinimal | null;
  updated_by: UserReadMinimal | null;
}

export interface DetectedIssueMitigationCreate {
  note: string;
}

/** A recorded mitigation can only be withdrawn, never edited. */
export interface DetectedIssueMitigationUpdate {
  status: "entered_in_error";
}

export interface DetectedIssueRead {
  id: string;
  status: DetectedIssueStatus;
  category: DetectedIssueCategory;
  severity: DetectedIssueSeverity;
  /** Free text about the issue: what was found and why it needs review. */
  note: string | null;
  patient: string;
  encounter: string;
  created_date: string;
  modified_date: string;
  created_by: UserReadMinimal | null;
  updated_by: UserReadMinimal | null;
}

export interface DetectedIssueRetrieve extends DetectedIssueRead {
  resources: DetectedIssueResource[];
  mitigation: DetectedIssueMitigation[];
}

export interface DetectedIssueCreate {
  status: DetectedIssueStatus;
  category: DetectedIssueCategory;
  severity: DetectedIssueSeverity;
  note?: string | null;
  encounter: string;
  resources?: DetectedIssueResourceCreate[];
}

/** Asks for the issues of an encounter that link any of the given records. */
export interface DetectedIssueResourceLookup {
  encounter: string;
  resource_type: DetectedIssueResourceType;
  /** 1 to 100 record ids. */
  resource_ids: string[];
}

export interface DetectedIssueUpdate extends Partial<
  Pick<DetectedIssueCreate, "status" | "category" | "severity">
> {
  /** The server does not take null here: an empty string clears the note. */
  note?: string;
}
