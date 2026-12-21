import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

import { useInfiniteList } from "@/hooks/useInfiniteList";
import { usePatientContext } from "@/hooks/usePatientUser";

import { navigate } from "@/lib/router/navigate";
import { DiagnosticReportStatus } from "@/types/emr/diagnosticReport/diagnosticReport";
import { PrescriptionStatus } from "@/types/emr/prescription/prescription";
import recordsApi from "@/types/otp/recordsApi";
import { silentUnlessSignedOut } from "@/Utils/patientToken";
import query from "@/Utils/request/query";

const RECORDS_PAGE_SIZE = 15;
const VISIT_RECORDS_LIMIT = 50;

export const READY_REPORT_STATUSES = [
  DiagnosticReportStatus.final,
  DiagnosticReportStatus.modified,
];

export const PROCESSING_REPORT_STATUSES = [
  DiagnosticReportStatus.registered,
  DiagnosticReportStatus.partial,
  DiagnosticReportStatus.preliminary,
];

export const PRESCRIPTION_STATUSES = [
  PrescriptionStatus.active,
  PrescriptionStatus.completed,
];

function usePatientAuth() {
  const { selectedPatient, tokenData } = usePatientContext();
  return {
    selectedPatient,
    phoneNumber: tokenData.phoneNumber,
    headers: { Authorization: `Bearer ${tokenData.token}` },
    enabled: !!tokenData.token,
  };
}

interface ListOptions {
  enabled?: boolean;
}

export function usePatientReports(
  status?: DiagnosticReportStatus[],
  options: ListOptions = {},
) {
  const { selectedPatient, phoneNumber, headers, enabled } = usePatientAuth();
  const statusParam = status?.join(",");
  return useInfiniteList({
    queryKey: [
      "patient_reports",
      phoneNumber,
      selectedPatient?.id,
      statusParam,
    ],
    ...query.infinite(recordsApi.listDiagnosticReports, {
      queryParams: { patient: selectedPatient?.id, status: statusParam },
      headers,
      pageSize: RECORDS_PAGE_SIZE,
      silent: silentUnlessSignedOut,
    }),
    enabled: enabled && !!selectedPatient && (options.enabled ?? true),
  });
}

export function usePatientPrescriptions(
  status: PrescriptionStatus[] = PRESCRIPTION_STATUSES,
  options: ListOptions = {},
) {
  const { selectedPatient, phoneNumber, headers, enabled } = usePatientAuth();
  const statusParam = status.join(",");
  return useInfiniteList({
    queryKey: [
      "patient_prescriptions",
      phoneNumber,
      selectedPatient?.id,
      statusParam,
    ],
    ...query.infinite(recordsApi.listMedicationPrescriptions, {
      queryParams: {
        patient: selectedPatient?.id,
        status: statusParam,
      },
      headers,
      pageSize: RECORDS_PAGE_SIZE,
      silent: silentUnlessSignedOut,
    }),
    enabled: enabled && !!selectedPatient && (options.enabled ?? true),
  });
}

/** The record API doesn't say whose record it is, so a switch leaves the page. */
export function useRecordsListOnPatientSwitch() {
  const selectedId = usePatientContext().selectedPatient?.id;
  const openedFor = useRef(selectedId);
  useEffect(() => {
    if (!selectedId) return;
    openedFor.current ??= selectedId;
    if (selectedId !== openedFor.current) {
      navigate({ to: "/patient/records", replace: true });
    }
  }, [selectedId]);
}

export function usePatientReport(id: string) {
  const { phoneNumber, headers, enabled } = usePatientAuth();
  return useQuery({
    queryKey: ["patient_report", phoneNumber, id],
    queryFn: query(recordsApi.getDiagnosticReport, {
      pathParams: { id },
      headers,
      silent: silentUnlessSignedOut,
    }),
    enabled,
  });
}

export function usePatientPrescription(id?: string) {
  const { phoneNumber, headers, enabled } = usePatientAuth();
  return useQuery({
    queryKey: ["patient_prescription", phoneNumber, id],
    queryFn: query(recordsApi.getMedicationPrescription, {
      pathParams: { id: id ?? "" },
      headers,
      silent: silentUnlessSignedOut,
    }),
    enabled: enabled && !!id,
  });
}

export function usePatientEncounterRecords(encounterId?: string) {
  const { phoneNumber, headers, enabled } = usePatientAuth();
  const isEnabled = enabled && !!encounterId;
  const queryParams = { encounter: encounterId, limit: VISIT_RECORDS_LIMIT };

  const reports = useQuery({
    queryKey: ["patient_visit_reports", phoneNumber, encounterId],
    queryFn: query(recordsApi.listDiagnosticReports, {
      queryParams: {
        ...queryParams,
        status: READY_REPORT_STATUSES.join(","),
      },
      headers,
      silent: silentUnlessSignedOut,
    }),
    enabled: isEnabled,
  });
  const prescriptions = useQuery({
    queryKey: ["patient_visit_prescriptions", phoneNumber, encounterId],
    queryFn: query(recordsApi.listMedicationPrescriptions, {
      queryParams: {
        ...queryParams,
        status: PRESCRIPTION_STATUSES.join(","),
      },
      headers,
      silent: silentUnlessSignedOut,
    }),
    enabled: isEnabled,
  });

  return {
    reports: reports.data?.results ?? [],
    prescriptions: prescriptions.data?.results ?? [],
    isLoading: isEnabled && (reports.isLoading || prescriptions.isLoading),
    isError: reports.isError || prescriptions.isError,
    refetch: () => {
      if (reports.isError) reports.refetch();
      if (prescriptions.isError) prescriptions.refetch();
    },
  };
}
