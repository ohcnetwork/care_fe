import { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";

import { PublicPatientRead } from "@/types/emr/patient/patient";

import { PeopleList } from "./PeopleList";

export function PatientSwitcherDrawer({
  open,
  onOpenChange,
  patients,
  selectedId,
  onSelect,
  addAction,
  title,
  description,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  patients: PublicPatientRead[];
  selectedId?: string;
  onSelect: (patient: PublicPatientRead) => void;
  addAction?: ReactNode;
  title?: string;
  description?: string | null;
}) {
  const { t } = useTranslation();
  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent className="md:mx-auto md:max-w-lg">
        <DrawerHeader showCloseButton className="px-5 pt-2 pb-0 text-left">
          <DrawerTitle className="text-xl font-bold tracking-tight">
            {title ?? t("switch_patient")}
          </DrawerTitle>
          {description !== null && (
            <DrawerDescription>
              {description ?? t("patient_switcher_description")}
            </DrawerDescription>
          )}
        </DrawerHeader>
        <div className="min-h-0 overflow-y-auto px-5 pt-4 pb-6">
          <PeopleList
            patients={patients}
            selectedId={selectedId}
            onSelect={onSelect}
            onPick={() => onOpenChange(false)}
            addAction={addAction}
            onAdd={() => onOpenChange(false)}
          />
        </div>
      </DrawerContent>
    </Drawer>
  );
}
