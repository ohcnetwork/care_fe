import type { Code } from "@/types/base/code/code";
import type { ServiceRequestReadSpec } from "@/types/emr/serviceRequest/serviceRequest";

/**
 * ServiceRequest.category is a clinical classification; DiagnosticReport.category
 * uses the host's HL7 v2-0074 diagnostic service sections value set instead.
 * Preserve the existing Laboratory default for other classifications until their
 * report department mappings are specified separately.
 */
export function getDiagnosticReportCategory(
  category: ServiceRequestReadSpec["category"],
): Code {
  return category === "imaging"
    ? {
        code: "RAD",
        display: "Radiology",
        system: "http://terminology.hl7.org/CodeSystem/v2-0074",
      }
    : {
        code: "LAB",
        display: "Laboratory",
        system: "http://terminology.hl7.org/CodeSystem/v2-0074",
      };
}
