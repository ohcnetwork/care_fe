import { Code } from "@/types/base/code/code";
import { HttpMethod, PaginatedResponse, Type } from "@/Utils/request/types";

import {
  DiagnosticReportCreate,
  DiagnosticReportRead,
  DiagnosticReportUpdate,
} from "./diagnosticReport";

export default {
  listDiagnosticReports: {
    path: "/api/v1/patient/{patient_external_id}/diagnostic_report/",
    method: HttpMethod.GET,
    TRes: Type<PaginatedResponse<DiagnosticReportRead>>(),
  },

  /**
   * The distinct codes of the patient's reports: one per test, however often
   * it was repeated. Takes the filters of the list, such as `encounter` and
   * `status`. Reports without a code are left out.
   */
  listUniqueReportCodes: {
    path: "/api/v1/patient/{patient_external_id}/diagnostic_report/get_unique_reports/",
    method: HttpMethod.GET,
    TRes: Type<Code[]>(),
  },

  createDiagnosticReport: {
    path: "/api/v1/patient/{patient_external_id}/diagnostic_report/",
    method: HttpMethod.POST,
    TRes: Type<DiagnosticReportRead>(), // Response seems similar to Read
    TBody: Type<DiagnosticReportCreate>(),
  },

  retrieveDiagnosticReport: {
    path: "/api/v1/patient/{patient_external_id}/diagnostic_report/{external_id}/",
    method: HttpMethod.GET,
    TRes: Type<DiagnosticReportRead>(),
  },

  updateDiagnosticReport: {
    path: "/api/v1/patient/{patient_external_id}/diagnostic_report/{external_id}/",
    method: HttpMethod.PUT,
    TRes: Type<DiagnosticReportRead>(),
    TBody: Type<DiagnosticReportUpdate>(),
  },
};
