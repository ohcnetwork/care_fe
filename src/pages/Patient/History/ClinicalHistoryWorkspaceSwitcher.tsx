import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useLayoutEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

import useAuthUser from "@/hooks/useAuthUser";

import { navigate } from "@/lib/router/navigate";
import { EncounterWorkspacePicker } from "@/pages/Encounters/workspace/EncounterWorkspacePicker";
import { saveWorkspaceChoice } from "@/pages/Encounters/workspace/saveWorkspaceChoice";
import { historyEntryTab } from "@/pages/Encounters/workspace/useClinicalHistoryEntryTab";
import { useEncounterWorkspaces } from "@/pages/Encounters/workspace/useEncounterWorkspaces";
import { WorkspaceRead } from "@/types/workspace/workspace";

/** Changes the workspace shared with encounters from clinical history. */
export function ClinicalHistoryWorkspaceSwitcher({
  patientId,
}: {
  patientId: string;
}) {
  const { t } = useTranslation();
  const user = useAuthUser();
  const queryClient = useQueryClient();
  const currentPatient = useRef<string | undefined>(patientId);
  useLayoutEffect(() => {
    currentPatient.current = patientId;
    return () => {
      currentPatient.current = undefined;
    };
  }, [patientId]);
  const { defaults, list, workspace } = useEncounterWorkspaces();
  const save = useMutation({
    mutationFn: ({
      choice,
    }: {
      choice: WorkspaceRead | null;
      patientId: string;
    }) =>
      saveWorkspaceChoice(
        choice,
        new Set((list.data ?? []).map(({ id }) => id)),
      ),
    onSettled: async (_, error, { choice, patientId: savedFor }) => {
      await queryClient.invalidateQueries({
        queryKey: ["workspace-user-defaults", user.id],
      });
      if (error || currentPatient.current !== savedFor) return;
      // Open the chosen layout's first tab, keeping the way back.
      const target = new URL(historyEntryTab(choice), window.location.href);
      target.search = window.location.search;
      navigate({ href: `${target.pathname}${target.search}` });
    },
  });
  const select = (choice: WorkspaceRead | null) => {
    if (save.isPending) return;
    save.mutate({ choice, patientId });
  };

  return (
    <EncounterWorkspacePicker
      workspaces={list.data ?? []}
      workspaceId={workspace?.id}
      isLoading={defaults.isLoading || list.isLoading}
      isError={defaults.isError || list.isError}
      onRetry={() => {
        defaults.refetch();
        list.refetch();
      }}
      onSelect={select}
      onUseStandard={() => select(null)}
      isSaving={save.isPending}
      saveError={save.isError && save.variables?.patientId === patientId}
      standardName={t("encounter_workspace_standard_history")}
    />
  );
}
