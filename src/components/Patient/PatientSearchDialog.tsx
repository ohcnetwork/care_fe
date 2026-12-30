import { useRef } from "react";
import { useTranslation } from "react-i18next";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { useIsMobile } from "@/hooks/use-mobile";
import { navigate } from "@/lib/router/navigate";
import { cn } from "@/lib/utils";

import {
  PatientFilterActionGroup,
  PatientIdentifierFilter,
} from "@/components/Patient/PatientIdentifierFilter";

import { useFacilityVisitSearch } from "@/pages/Encounters/encounter-search/EncounterSearch";
import { PatientRead } from "@/types/emr/patient/patient";

interface PatientSearchDialogProps {
  facilityId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The page's actions, listed after the patients. */
  actions: PatientFilterActionGroup[];
}

/**
 * The global search of a facility: finds a patient by any identifier, as the
 * list filters do, and opens their Patient Home. The page's actions follow.
 */
export function PatientSearchDialog({
  facilityId,
  open,
  onOpenChange,
  actions,
}: PatientSearchDialogProps) {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  const inputRef = useRef<HTMLInputElement>(null);
  const visitSearch = useFacilityVisitSearch(facilityId, () =>
    onOpenChange(false),
  );

  // A patient found by an identifier opens on Patient Home, which confirms
  // them by phone number and year of birth as the patient search page does.
  // A scan gives only their id, and Patient Home can't confirm a record
  // without a year of birth: those open their page.
  const openPatient = (
    patientId: string | undefined,
    _name?: string,
    patient?: PatientRead,
  ) => {
    if (!patientId) return;
    onOpenChange(false);
    if (patient?.year_of_birth) {
      navigate({
        to: "/facility/$facilityId/patients/home",
        params: { facilityId },
        search: {
          phone_number: patient.phone_number,
          year_of_birth: patient.year_of_birth.toString(),
          partial_id: patient.id.slice(0, 5),
        },
      });
    } else {
      navigate({
        to: "/facility/$facilityId/patient/$patientId/{-$tab}",
        params: { facilityId, patientId },
      });
    }
  };

  const search = (
    // Marks this dialog for shortcut handling: actions chosen here run
    // against the page underneath.
    <div
      data-shortcut-command-dialog
      // The drawer's body clips its edges; the inset keeps focus rings whole.
      className={cn("flex min-h-0 flex-1 flex-col gap-1", isMobile && "p-1")}
    >
      <PatientIdentifierFilter
        inline
        inputRef={inputRef}
        label={t("search_patients_and_actions")}
        placeholder={t("patient_search_dialog_placeholder")}
        onSelect={openPatient}
        textSearch={visitSearch}
        actions={actions}
        onDismiss={() => onOpenChange(false)}
        // The form starts with the phone number searched for, if any.
        onAddPatient={(phoneNumber) => {
          onOpenChange(false);
          navigate({
            to: "/facility/$facilityId/patient/create",
            params: { facilityId },
            search: phoneNumber ? { phone_number: phoneNumber } : undefined,
          });
        }}
        scanLabelClassName="hidden sm:inline"
        className="shadow-none"
      />
    </div>
  );

  if (isMobile) {
    return (
      <Drawer open={open} onOpenChange={onOpenChange}>
        <DrawerContent height="fixed" className="p-0.5" initialFocus={inputRef}>
          <DrawerHeader className="py-1 pr-3 pl-2 md:pb-2" showCloseButton>
            <DrawerTitle>{t("search")}</DrawerTitle>
            <DrawerDescription className="sr-only">
              {t("patient_search_dialog_description")}
            </DrawerDescription>
          </DrawerHeader>
          {search}
        </DrawerContent>
      </Drawer>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="bg-foreground/10 top-1/4 translate-y-0 overflow-hidden p-1.5 md:max-w-2xl"
        // min-w-0: a long search stays in the dialog's grid column.
        innerClassName="bg-background flex min-w-0 flex-col gap-1 rounded-lg p-1 text-sm"
        showCloseButton={false}
        initialFocus={inputRef}
      >
        <DialogHeader className="sr-only" showCloseButton={false}>
          <DialogTitle>{t("search")}</DialogTitle>
          <DialogDescription>
            {t("patient_search_dialog_description")}
          </DialogDescription>
        </DialogHeader>
        {search}
      </DialogContent>
    </Dialog>
  );
}
