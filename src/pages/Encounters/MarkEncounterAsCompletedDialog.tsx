import React, { useRef } from "react";
import { useTranslation } from "react-i18next";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

import {
  getAppointmentToClose,
  getTokenToClose,
  useEncounterProgressController,
} from "@/pages/Encounters/utils/useEncounterProgressController";
import { PLUGIN_Component } from "@/PluginEngine";
import { EncounterRead } from "@/types/emr/encounter/encounter";
import { ShortcutBadge } from "@/Utils/keyboardShortcutComponents";
import { AlertTriangleIcon } from "lucide-react";

export function MarkEncounterAsCompletedDialog({
  encounter,
  completeEverythingToMark,
  ...props
}: {
  encounter: EncounterRead;
  completeEverythingToMark?: boolean;
} & React.ComponentProps<typeof AlertDialog>) {
  const { t } = useTranslation();
  // Open on Mark as Complete, so Enter (the hint on the button) confirms.
  const confirmRef = useRef<HTMLButtonElement>(null);
  const { completeEncounter, completeEverything } =
    useEncounterProgressController({
      encounter,
    });

  if (!encounter) return null;

  const closesAppointment = !!getAppointmentToClose(encounter);
  const closesToken = !!getTokenToClose(encounter);

  const closeWarning =
    closesAppointment && closesToken
      ? t("mark_everything_as_complete_description")
      : closesAppointment
        ? t("appointment_will_be_closed_warning")
        : closesToken
          ? t("token_will_be_closed_warning")
          : null;

  return (
    <AlertDialog {...props}>
      <AlertDialogContent initialFocus={confirmRef}>
        <AlertDialogHeader className="pb-0 md:pb-0">
          <AlertDialogTitle>{t("mark_as_complete")}</AlertDialogTitle>
          <AlertDialogDescription className="flex flex-col gap-1">
            <span>{t("mark_encounter_as_complete_confirmation")}</span>
            {completeEverythingToMark && closeWarning && (
              <div className="bg-yellow-50 flex gap-1 items-center justify-start rounded-md p-1">
                <AlertTriangleIcon className="text-yellow-500 size-4" />
                <span className="block text-sm text-yellow-900">
                  {closeWarning}
                </span>
              </div>
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>

        <div className="px-4 empty:hidden md:px-6">
          <PLUGIN_Component
            __name="PatientInfoCardMarkAsComplete"
            encounter={encounter}
          />
        </div>

        <AlertDialogFooter>
          <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
          <AlertDialogAction
            ref={confirmRef}
            variant="primary"
            onClick={() => {
              if (completeEverythingToMark) {
                completeEverything();
              } else {
                completeEncounter();
              }
            }}
          >
            {t("mark_as_complete")}
            <ShortcutBadge actionId="submit-action" />
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
