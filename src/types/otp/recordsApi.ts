import { HttpMethod, PaginatedResponse, Type } from "@/Utils/request/types";
import {
  PublicDiagnosticReport,
  PublicDiagnosticReportRetrieve,
  PublicMedicationPrescription,
  PublicMedicationPrescriptionRetrieve,
} from "@/types/otp/records";

export default {
  listDiagnosticReports: {
    path: "/api/v1/otp/diagnostic_report/",
    method: HttpMethod.GET,
    TRes: Type<PaginatedResponse<PublicDiagnosticReport>>(),
  },
  getDiagnosticReport: {
    path: "/api/v1/otp/diagnostic_report/{id}/",
    method: HttpMethod.GET,
    TRes: Type<PublicDiagnosticReportRetrieve>(),
  },
  listMedicationPrescriptions: {
    path: "/api/v1/otp/medication_prescription/",
    method: HttpMethod.GET,
    TRes: Type<PaginatedResponse<PublicMedicationPrescription>>(),
  },
  getMedicationPrescription: {
    path: "/api/v1/otp/medication_prescription/{id}/",
    method: HttpMethod.GET,
    TRes: Type<PublicMedicationPrescriptionRetrieve>(),
  },
} as const;
