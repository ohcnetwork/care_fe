import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  CircleCheckIcon,
  CircleStopIcon,
  EllipsisVertical,
  PauseIcon,
  PlayIcon,
} from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import ConfirmActionDialog from "@/components/Common/ConfirmActionDialog";

import mutate from "@/Utils/request/mutate";
import {
  displayMedicationName,
  MedicationRequestRead,
  MedicationRequestStatus,
} from "@/types/emr/medicationRequest/medicationRequest";
import medicationRequestApi from "@/types/emr/medicationRequest/medicationRequestApi";

interface MedicationStatusMenuProps {
  patientId: string;
  /** The medications to change together: one, or all the orders of a medicine. */
  medications: MedicationRequestRead[];
  /** A small borderless trigger, for dense rows. */
  subtle?: boolean;
  /** More items for the menu, shown first. */
  children?: React.ReactNode;
}

/**
 * The menu to put medications on hold, resume them, complete them or
 * discontinue them. Acts on the ones that are active or on hold. With none of
 * those and no other item, it renders nothing.
 */
export function MedicationStatusMenu({
  patientId,
  medications,
  subtle = false,
  children,
}: MedicationStatusMenuProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  // Ending or completing a medication is final here, so it is confirmed first.
  const [toConfirm, setToConfirm] = React.useState<"ended" | "completed">();

  const { mutate: updateStatus, isPending } = useMutation({
    mutationFn: mutate(medicationRequestApi.upsert, {
      pathParams: { patientId },
    }),
    onSuccess: () => {
      toast.success(t("medication_status_updated"));
      // The medication lists, the administration tabs and the prescriptions
      // all show the same medications.
      for (const queryKey of [
        "medication_requests",
        "medication_requests_active",
        "medication_requests_stopped",
        "prescription",
      ]) {
        queryClient.invalidateQueries({ queryKey: [queryKey] });
      }
    },
  });

  const active = medications.filter(({ status }) => status === "active");
  const onHold = medications.filter(({ status }) => status === "on_hold");
  const running = [...active, ...onHold];

  const setStatus = (
    targets: MedicationRequestRead[],
    status: MedicationRequestStatus,
  ) =>
    updateStatus({
      datapoints: targets.map((medication) => ({ ...medication, status })),
    });

  if (running.length === 0 && !children) {
    return null;
  }

  const name =
    running.length > 1
      ? t("medication_orders_count", {
          name: displayMedicationName(running[0]),
          count: running.length,
        })
      : displayMedicationName(running[0]);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant={subtle ? "ghost" : "outline"}
            size={subtle ? "icon-sm" : "icon"}
            aria-label={t("more_actions")}
            disabled={isPending}
          >
            <EllipsisVertical />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {children}
          {active.length > 0 && (
            <DropdownMenuItem onSelect={() => setStatus(active, "on_hold")}>
              <PauseIcon />
              {t("put_on_hold")}
            </DropdownMenuItem>
          )}
          {onHold.length > 0 && (
            <DropdownMenuItem onSelect={() => setStatus(onHold, "active")}>
              <PlayIcon />
              {t("resume")}
            </DropdownMenuItem>
          )}
          {running.length > 0 && (
            <>
              <DropdownMenuItem onSelect={() => setToConfirm("completed")}>
                <CircleCheckIcon />
                {t("mark_as_completed")}
              </DropdownMenuItem>
              <DropdownMenuItem
                variant="destructive"
                onSelect={() => setToConfirm("ended")}
              >
                <CircleStopIcon />
                {t("discontinue")}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <ConfirmActionDialog
        open={!!toConfirm}
        onOpenChange={(open) => !open && setToConfirm(undefined)}
        title={
          toConfirm === "completed"
            ? t("mark_as_completed")
            : t("discontinue_medication")
        }
        description={t(
          toConfirm === "completed"
            ? "complete_medication_confirmation"
            : "discontinue_medication_confirmation",
          { name },
        )}
        confirmText={
          toConfirm === "completed" ? t("mark_as_completed") : t("discontinue")
        }
        variant={toConfirm === "completed" ? "primary" : "destructive"}
        onConfirm={() => {
          if (toConfirm) setStatus(running, toConfirm);
          setToConfirm(undefined);
        }}
      />
    </>
  );
}
