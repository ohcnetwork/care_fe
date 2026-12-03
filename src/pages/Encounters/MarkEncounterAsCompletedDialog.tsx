import React, { useId, useState } from "react";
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
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  FieldTitle,
} from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";

import { cn } from "@/lib/utils";
import { useEncounterProgressController } from "@/pages/Encounters/utils/useEncounterProgressController";
import { PLUGIN_Component } from "@/PluginEngine";
import { EncounterRead } from "@/types/emr/encounter/encounter";
import { ShortcutBadge } from "@/Utils/keyboardShortcutComponents";
import { shortcutActionHandler } from "@/Utils/keyboardShortcutUtils";

type CompletionScope = "everything" | "encounter";

export function MarkEncounterAsCompletedDialog({
  encounter,
  completeEverythingToMark,
  ...props
}: {
  encounter: EncounterRead;
  /** Offer to also close the encounter's open appointment and token. */
  completeEverythingToMark?: boolean;
} & React.ComponentProps<typeof AlertDialog>) {
  const { t } = useTranslation();
  const groupId = useId();
  const [scope, setScope] = useState<CompletionScope>("everything");
  const { completeEncounter, completeEverything } =
    useEncounterProgressController({ encounter });

  const closesLinkedItems =
    !!completeEverythingToMark && scope === "everything";
  const actionLabel = closesLinkedItems
    ? t("mark_all_as_complete")
    : t("complete_encounter");

  const scopeOptions: {
    value: CompletionScope;
    title: string;
    description: string;
  }[] = [
    {
      value: "everything",
      title: t("complete_encounter_and_linked_items"),
      description: t("complete_encounter_and_linked_items_description"),
    },
    {
      value: "encounter",
      title: t("complete_just_the_encounter"),
      description: t("complete_just_the_encounter_description"),
    },
  ];

  return (
    <AlertDialog
      {...props}
      onOpenChange={(open, eventDetails) => {
        // The dialog stays mounted between openings.
        if (!open) setScope("everything");
        props.onOpenChange?.(open, eventDetails);
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader
          className={cn(
            "pb-0 md:pb-0",
            completeEverythingToMark && "grid-rows-[auto]",
          )}
        >
          <AlertDialogTitle>{t("complete_encounter")}</AlertDialogTitle>
          {!completeEverythingToMark && (
            <AlertDialogDescription>
              {t("mark_encounter_as_complete_confirmation")}
            </AlertDialogDescription>
          )}
        </AlertDialogHeader>

        {completeEverythingToMark && (
          <div className="-mt-3 px-4 md:px-6">
            <RadioGroup<CompletionScope>
              value={scope}
              onValueChange={setScope}
              aria-label={t("complete_encounter")}
              onKeyDown={(event) => {
                if (event.key === "Enter" && event.shiftKey) {
                  shortcutActionHandler("submit-action")();
                }
              }}
            >
              {scopeOptions.map((option) => {
                const id = `${groupId}-${option.value}`;
                return (
                  <FieldLabel key={option.value} htmlFor={id}>
                    <Field orientation="horizontal">
                      <RadioGroupItem id={id} value={option.value} />
                      <FieldContent>
                        <FieldTitle>{option.title}</FieldTitle>
                        <FieldDescription>
                          {option.description}
                        </FieldDescription>
                      </FieldContent>
                    </Field>
                  </FieldLabel>
                );
              })}
            </RadioGroup>
          </div>
        )}

        <div className="px-4 empty:hidden md:px-6">
          <PLUGIN_Component
            __name="PatientInfoCardMarkAsComplete"
            encounter={encounter}
          />
        </div>

        <AlertDialogFooter>
          <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
          <AlertDialogAction
            variant="primary"
            onClick={closesLinkedItems ? completeEverything : completeEncounter}
          >
            {actionLabel}
            <ShortcutBadge actionId="submit-action" />
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
