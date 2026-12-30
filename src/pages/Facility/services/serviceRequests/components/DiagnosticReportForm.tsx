import {
  useIsMutating,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Code } from "@/types/base/code/code";
import { DiagnosticReportStatus } from "@/types/emr/diagnosticReport/diagnosticReport";
import diagnosticReportApi from "@/types/emr/diagnosticReport/diagnosticReportApi";
import { Status as ServiceRequestStatus } from "@/types/emr/serviceRequest/serviceRequest";
import mutate from "@/Utils/request/mutate";

import { CreateDiagnosticReportForm } from "./CreateDiagnosticReportForm";
import { getDiagnosticReportCategory } from "./diagnosticReportCategory";
import { getDiagnosticReportCreationState } from "./diagnosticReportCreation";
import { DiagnosticReportFormProps } from "./diagnosticReportFormTypes";
import { DiagnosticReportItem } from "./DiagnosticReportItem";
import { ReportTypePicker } from "./ReportTypePicker";

export type { SavedReportSignal } from "./diagnosticReportFormTypes";

export function DiagnosticReportForm({
  patientId,
  serviceRequestId,
  observationDefinitions,
  diagnosticReports,
  activityDefinition,
  specimens,
  disableEdit,
  facilityId,
  serviceRequestStatus,
  serviceRequestCategory,
  onReportSaved,
}: DiagnosticReportFormProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const [showReportTypeSelect, setShowReportTypeSelect] = useState(false);

  const {
    hasCollectedSpecimens,
    isMultipleDiagnosticReport,
    availableReportCodes,
    activeDiagnosticReports,
    showCreateReportForm,
  } = getDiagnosticReportCreationState({
    diagnosticReports,
    activityDefinition,
    specimens,
    serviceRequestStatus,
  });

  // Creating a new diagnostic report
  const mutationKey = ["report-create", serviceRequestId];
  const isCreatingReport = useIsMutating({ mutationKey }) > 0;
  const { mutate: createDiagnosticReport } = useMutation({
    mutationKey,
    mutationFn: mutate(diagnosticReportApi.createDiagnosticReport, {
      pathParams: {
        patient_external_id: patientId,
      },
    }),
    onSuccess: async () => {
      toast.success(t("diagnostic_report_created_successfully"));
      await queryClient.invalidateQueries({
        queryKey: ["serviceRequest", facilityId, serviceRequestId],
      });
    },
  });

  function handleCreateReport(code?: Code) {
    if (
      disableEdit ||
      queryClient.isMutating({ mutationKey }) ||
      serviceRequestStatus === ServiceRequestStatus.completed
    )
      return;
    if (!hasCollectedSpecimens) {
      toast.error(t("specimen_collection_required"));
      return;
    }

    createDiagnosticReport({
      status: DiagnosticReportStatus.preliminary,
      category: getDiagnosticReportCategory(serviceRequestCategory),
      service_request: serviceRequestId,
      code: code || undefined,
    });
  }

  return (
    <>
      {activeDiagnosticReports.length > 0 && (
        <section className="overflow-hidden rounded-lg border border-border bg-white shadow-xs">
          <h5 className="px-4 py-3 font-semibold text-foreground sm:px-5">
            {t("test_result_entries")}
          </h5>
          <div className="divide-y divide-soft-border border-t border-border">
            {activeDiagnosticReports.map((report) => (
              <DiagnosticReportItem
                key={report.id}
                report={report}
                patientId={patientId}
                serviceRequestId={serviceRequestId}
                observationDefinitions={observationDefinitions}
                disableEdit={disableEdit}
                isMultipleDiagnosticReport={isMultipleDiagnosticReport}
                facilityId={facilityId}
                onReportSaved={onReportSaved}
              />
            ))}
          </div>
          {isMultipleDiagnosticReport && availableReportCodes.length > 0 && (
            <div className="border-t border-border px-4 py-2 sm:px-5">
              {showReportTypeSelect ? (
                <ReportTypePicker
                  availableReportCodes={availableReportCodes}
                  hasCollectedSpecimens={hasCollectedSpecimens}
                  disableEdit={disableEdit || isCreatingReport}
                  onCreateReport={(code) => {
                    handleCreateReport(code);
                    setShowReportTypeSelect(false);
                  }}
                  onDismiss={() => setShowReportTypeSelect(false)}
                  className="border-0 bg-transparent p-0"
                />
              ) : (
                <Button
                  variant="link"
                  className="px-0"
                  onClick={() => {
                    setShowReportTypeSelect(true);
                  }}
                  disabled={
                    disableEdit || isCreatingReport || !hasCollectedSpecimens
                  }
                >
                  <Plus className="size-4" />
                  {t("another_diagnostic_report")}
                </Button>
              )}
            </div>
          )}
        </section>
      )}
      {showCreateReportForm && (
        <CreateDiagnosticReportForm
          availableReportCodes={availableReportCodes}
          hasCollectedSpecimens={hasCollectedSpecimens}
          isMultipleDiagnosticReport={isMultipleDiagnosticReport}
          disableEdit={disableEdit || isCreatingReport}
          serviceRequestId={serviceRequestId}
          handleCreateReport={handleCreateReport}
        />
      )}
    </>
  );
}
