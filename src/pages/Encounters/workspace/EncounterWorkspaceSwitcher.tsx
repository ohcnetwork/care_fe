import { appendReferralNativeContext } from "@/components/Referral/referralNativeNavigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useLayoutEffect, useRef } from "react";

import useAuthUser from "@/hooks/useAuthUser";

import { navigate } from "@/lib/router/navigate";
import { EncounterTab } from "@/pages/Encounters/EncounterNavigation";
import { useEncounter } from "@/pages/Encounters/utils/EncounterProvider";
import { EncounterClass } from "@/types/emr/encounter/encounter";
import { WorkspaceRead } from "@/types/workspace/workspace";

import { EncounterWorkspacePicker } from "./EncounterWorkspacePicker";
import { parseEncounterWorkspace } from "./parseEncounterWorkspace";
import { saveWorkspaceChoice } from "./saveWorkspaceChoice";
import { useEncounterWorkspaces } from "./useEncounterWorkspaces";

export function EncounterWorkspaceSwitcher({
  systemTabs,
}: {
  systemTabs: Record<string, EncounterTab>;
}) {
  const user = useAuthUser();
  const queryClient = useQueryClient();
  const { selectedEncounter, isSelectedEncounterLoading } = useEncounter();
  const selectionKey = selectedEncounter
    ? `${selectedEncounter.id}:${selectedEncounter.encounter_class}`
    : undefined;
  const currentEncounter = useRef(selectionKey);
  useLayoutEffect(() => {
    currentEncounter.current = selectionKey;
    return () => {
      currentEncounter.current = undefined;
    };
  }, [selectionKey]);
  const { defaults, list, workspace } = useEncounterWorkspaces(
    selectedEncounter?.encounter_class,
  );
  const save = useMutation({
    mutationFn: ({
      choice,
    }: {
      // null clears the saved choice so the standard screens apply.
      choice: WorkspaceRead | null;
      encounterClass: EncounterClass;
      encounterId: string;
    }) =>
      saveWorkspaceChoice(
        choice,
        new Set((list.data ?? []).map(({ id }) => id)),
      ),
    onSettled: async (_, error, { choice, encounterId, encounterClass }) => {
      await queryClient.invalidateQueries({
        queryKey: ["workspace-user-defaults", user.id],
      });
      if (
        error ||
        currentEncounter.current !== `${encounterId}:${encounterClass}`
      )
        return;
      const firstPage = (
        choice
          ? parseEncounterWorkspace(choice.template, Object.keys(systemTabs))
              .pages
          : []
      ).find(
        (page) =>
          !page.hidden &&
          (page.kind !== "system" || systemTabs[page.key]?.visible !== false),
      );
      const target = new URL(
        firstPage ? firstPage.key : "updates",
        window.location.href,
      );
      const selectedEncounterParam = new URLSearchParams(
        window.location.search,
      ).get("selectedEncounter");
      target.search = selectedEncounterParam
        ? new URLSearchParams({
            selectedEncounter: selectedEncounterParam,
          }).toString()
        : "";
      navigate({
        href: appendReferralNativeContext(
          `${target.pathname}${target.search}`,
          window.location.search,
        ),
      });
    },
  });

  const select = (choice: WorkspaceRead | null) => {
    if (!selectedEncounter || isSelectedEncounterLoading || save.isPending)
      return;
    save.mutate({
      choice,
      encounterClass: selectedEncounter.encounter_class,
      encounterId: selectedEncounter.id,
    });
  };

  return (
    <EncounterWorkspacePicker
      key={selectedEncounter?.id}
      workspaces={list.data ?? []}
      workspaceId={workspace?.id}
      isLoading={
        defaults.isLoading || list.isLoading || isSelectedEncounterLoading
      }
      isError={defaults.isError || list.isError}
      onRetry={() => {
        defaults.refetch();
        list.refetch();
      }}
      onSelect={select}
      onUseStandard={() => select(null)}
      isSaving={save.isPending}
      saveError={
        save.isError &&
        save.variables?.encounterId === selectedEncounter?.id &&
        save.variables?.encounterClass === selectedEncounter?.encounter_class
      }
    />
  );
}
