import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { Button } from "@/components/ui/button";
import { useAppSidebar } from "@/components/ui/sidebar/app-sidebar-provider";
import { SidebarUserAvatar } from "@/components/ui/sidebar/sidebar-user-avatar";

import { usePatientContext } from "@/hooks/usePatientUser";

import { PatientSwitcherDrawer } from "@/pages/Patient/components/PatientSwitcherDrawer";

interface PatientSwitcherProps {
  className?: string;
}

export function PatientSwitcher({ className }: PatientSwitcherProps) {
  const { t } = useTranslation();
  const { handleMenuOpenChange } = useAppSidebar();
  const [isOpen, setIsOpen] = useState(false);

  const patientUserContext = usePatientContext();
  const selected = patientUserContext?.selectedPatient;

  if (!patientUserContext || !selected) {
    return null;
  }

  const setOpen = (open: boolean) => {
    setIsOpen(open);
    handleMenuOpenChange(open);
  };

  return (
    <div className={cn("flex min-w-0", className)}>
      <Button
        variant="outline"
        size="sm"
        className="max-w-full gap-2 pl-0.5 font-normal shadow-sm"
        aria-label={`${t("switch_patient")}: ${selected.name}`}
        aria-expanded={isOpen}
        disabled={!patientUserContext.patients?.length}
        onClick={() => setOpen(true)}
      >
        <SidebarUserAvatar name={selected.name} />
        <span className="truncate font-medium">{selected.name}</span>
        <ChevronDown aria-hidden="true" className="text-muted-foreground" />
      </Button>
      <PatientSwitcherDrawer
        open={isOpen}
        onOpenChange={setOpen}
        patients={patientUserContext.patients ?? []}
        selectedId={selected.id}
        onSelect={patientUserContext.setSelectedPatient}
      />
    </div>
  );
}
