import {
  useIsMutating,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect, useEffectEvent } from "react";

import {
  DiagnosticReportStatus,
  type DiagnosticReportRead,
  type DiagnosticReportUpdate,
} from "@/types/emr/diagnosticReport/diagnosticReport";
import diagnosticReportApi from "@/types/emr/diagnosticReport/diagnosticReportApi";
import mutate from "@/Utils/request/mutate";

import type { ReportWorkspaceProps } from "./diagnosticReportFormTypes";
import type { DiagnosticReportDraft } from "./useDiagnosticReportDraft";

interface ReportWorkspaceSaveOptions extends Pick<
  ReportWorkspaceProps,
  "patientId" | "facilityId" | "serviceRequestId"
> {
  report?: DiagnosticReportRead;
  reportId: string;
  draft: DiagnosticReportDraft;
  text: string;
  enabled: boolean;
}

export function useReportWorkspaceSave({
  report,
  reportId,
  draft,
  text,
  patientId,
  facilityId,
  serviceRequestId,
  enabled,
}: ReportWorkspaceSaveOptions) {
  const client = useQueryClient();
  const mutationKey = ["report-save", reportId];
  const saving = useIsMutating({ mutationKey }) > 0;
  const updateReport = mutate(diagnosticReportApi.updateDiagnosticReport, {
    pathParams: { patient_external_id: patientId, external_id: reportId },
  });
  function acknowledge(saved: DiagnosticReportRead) {
    draft.saved(saved);
    void client.invalidateQueries({
      queryKey: ["serviceRequest", facilityId, serviceRequestId],
    });
  }
  const save = useMutation({
    mutationKey,
    mutationFn: async (payload: DiagnosticReportUpdate) => {
      const queue = draft.startTextSave();
      try {
        // Serialize pending edits even when the user switches reports.
        let request = payload;
        while (true) {
          const saved = await updateReport(request);
          const next = queue.take();
          if (
            next === undefined ||
            next === request.conclusion ||
            next === (saved.conclusion ?? "") ||
            saved.status !== DiagnosticReportStatus.preliminary
          )
            return saved;
          acknowledge(saved);
          request = {
            ...request,
            category: saved.category,
            code: saved.code,
            note: saved.note,
            conclusion: next,
          };
        }
      } finally {
        queue.finish();
      }
    },
    retry: false,
    onSuccess: acknowledge,
    onError: () => {
      // Refetch even if the panel has closed. Only a successful refresh can
      // confirm that an undo made during the failed write is already saved.
      const queryKey = ["diagnosticReport", reportId];
      void client
        .invalidateQueries({ queryKey, exact: true, refetchType: "all" })
        .then(() => {
          const state = client.getQueryState<DiagnosticReportRead>(queryKey);
          if (
            state?.data &&
            state.status === "success" &&
            !state.isInvalidated &&
            state.fetchStatus === "idle" &&
            !client.isMutating({ mutationKey })
          ) {
            draft.clearMatchingText(reportId, state.data.conclusion ?? "");
          }
        });
    },
  });
  const { mutate: submit, isPending, reset } = save;
  // A newer edit may have arrived while the failed PUT was pending.
  const saveFailed = save.isError && save.variables.conclusion === text;
  const canSave =
    !!report &&
    enabled &&
    text !== (report.conclusion ?? "") &&
    !saving &&
    !isPending;
  const saveDraft = () => {
    if (!canSave || client.isMutating({ mutationKey })) return;
    // A timer or unmount can run before React renders a fresh final status.
    const current = client.getQueryData<DiagnosticReportRead>([
      "diagnosticReport",
      reportId,
    ]);
    if (current?.status !== DiagnosticReportStatus.preliminary) return;
    submit({
      id: reportId,
      status: DiagnosticReportStatus.preliminary,
      category: current.category,
      code: current.code,
      note: current.note,
      conclusion: text,
    });
  };
  const autosave = canSave && draft.editedInWorkspace && !saveFailed;
  const flushText = useEffectEvent((leaving = false) => {
    if (
      leaving &&
      (saving || isPending) &&
      enabled &&
      draft.editedInWorkspace
    ) {
      draft.queueText(text);
    } else if (autosave) saveDraft();
  });
  useEffect(() => {
    if (!autosave) return;
    const timer = window.setTimeout(() => flushText(), 1700);
    return () => window.clearTimeout(timer);
  }, [autosave, text]);
  // Closing the panel or switching reports unmounts the keyed editor.
  // Check the latest eligibility here so results always require Save Results.
  useEffect(() => {
    return () => flushText(true);
  }, []);

  return { saveDraft, canSave, saving: saving || isPending, saveFailed, reset };
}

export type ReportWorkspaceSave = ReturnType<typeof useReportWorkspaceSave>;
