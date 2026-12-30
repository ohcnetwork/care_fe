import {
  useIsMutating,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect, useEffectEvent } from "react";

import {
  DiagnosticReportStatus,
  type DiagnosticReportRead,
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
  const queryKey = ["diagnosticReport", reportId];
  const save = useMutation({
    mutationKey,
    scope: { id: `report-save-${reportId}` },
    mutationFn: async (text: string) => {
      // A previous save can finish or the user can revise the draft while
      // this mutation waits. Never send a superseded or discarded edit.
      const current = client.getQueryData<DiagnosticReportRead>(queryKey);
      if (
        current?.status !== DiagnosticReportStatus.preliminary ||
        draft.getDraft()?.text !== text
      )
        return;
      if (text === (current.conclusion ?? "")) {
        draft.clearMatchingText(reportId, text);
        return;
      }
      return updateReport({
        id: reportId,
        status: DiagnosticReportStatus.preliminary,
        category: current.category,
        code: current.code,
        note: current.note,
        conclusion: text,
      });
    },
    retry: false,
    onSuccess: (saved) => {
      if (!saved) return;
      draft.saved(saved);
      void client.invalidateQueries({
        queryKey: ["serviceRequest", facilityId, serviceRequestId],
      });
    },
    onError: async () => {
      // Only a successful refresh can confirm an undo during a failed write.
      await client.invalidateQueries({
        queryKey,
        exact: true,
        refetchType: "all",
      });
      const state = client.getQueryState<DiagnosticReportRead>(queryKey);
      if (
        state?.data &&
        state.status === "success" &&
        !state.isInvalidated &&
        state.fetchStatus === "idle"
      ) {
        draft.clearMatchingText(reportId, state.data.conclusion ?? "");
      }
    },
  });
  const saveFailed = save.isError && save.variables === text;
  const canSave =
    !!report && enabled && text !== (report.conclusion ?? "") && !saving;
  function saveDraft() {
    if (canSave && !client.isMutating({ mutationKey })) save.mutate(text);
  }
  function flush() {
    // Closing and switching are explicit save actions, unlike leaving the
    // order. An undo may match the old server text until the first PUT lands.
    if (
      enabled &&
      draft.editedInWorkspace &&
      !saveFailed &&
      !(save.isPending && save.variables === text)
    )
      save.mutate(text);
  }
  const autosave = canSave && draft.editedInWorkspace && !saveFailed;
  const onTimeout = useEffectEvent(saveDraft);
  useEffect(() => {
    if (!autosave) return;
    const timer = window.setTimeout(() => onTimeout(), 1700);
    return () => window.clearTimeout(timer);
  }, [autosave, text]);

  return { saveDraft, flush, canSave, saving, saveFailed, reset: save.reset };
}

export type ReportWorkspaceSave = ReturnType<typeof useReportWorkspaceSave>;
