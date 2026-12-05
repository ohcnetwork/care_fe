import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle, Play } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";

import { useEncounter } from "@/pages/Encounters/utils/EncounterProvider";
import { encounterRequiresDischarge } from "@/pages/Encounters/utils/useEncounterProgressController";
import {
  EncounterRead,
  EncounterStatus,
} from "@/types/emr/encounter/encounter";
import encounterApi from "@/types/emr/encounter/encounterApi";
import { ShortcutBadge } from "@/Utils/keyboardShortcutComponents";
import mutate from "@/Utils/request/mutate";

export function EncounterProgressAction({
  encounter,
}: {
  encounter: EncounterRead;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const {
    actions: { markAsCompleted },
  } = useEncounter();

  const { mutate: startEncounter, isPending } = useMutation({
    mutationFn: mutate(encounterApi.update, {
      pathParams: { id: encounter.id },
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["encounter", encounter.id],
      });
    },
  });

  const buttonClassName = "h-8 rounded-lg px-3 shadow-none";

  if (
    encounter.status === EncounterStatus.PLANNED ||
    encounter.status === EncounterStatus.ON_HOLD
  ) {
    return (
      <Button
        variant="outline_primary"
        size="sm"
        className={buttonClassName}
        disabled={isPending}
        onClick={() =>
          startEncounter({ ...encounter, status: EncounterStatus.IN_PROGRESS })
        }
      >
        <Play aria-hidden="true" />
        {t("start_encounter")}
      </Button>
    );
  }

  return (
    <Button
      variant="outline_primary"
      size="sm"
      className={buttonClassName}
      onClick={() => markAsCompleted(true)}
    >
      <CheckCircle aria-hidden="true" />
      {encounterRequiresDischarge(encounter)
        ? t("mark_for_discharge")
        : t("complete")}
      <ShortcutBadge actionId="mark-as-completed" alwaysShow={false} />
    </Button>
  );
}
