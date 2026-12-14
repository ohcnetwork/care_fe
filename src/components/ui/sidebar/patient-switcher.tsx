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
  compact?: boolean;
}

function shortName(name: string) {
  const parts = name.trim().split(/\s+/);
  return parts.length < 2
    ? (parts[0] ?? "")
    : `${parts[0]} ${parts[parts.length - 1][0]}.`;
}

export function PatientSwitcher({ className, compact }: PatientSwitcherProps) {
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
        className={cn(
          "max-w-full gap-2 pl-1 font-normal shadow-sm [&_[data-slot=avatar]]:size-6 [&_[data-slot=avatar]_*]:text-[10px]",
          compact &&
            // Button corners come from --radius, so a round chip sets it; the
            // avatar inside sets it back.
            "h-auto min-h-11 [--radius:9999px] border-gray-200 bg-gray-50 py-1.5 pr-3 pl-1.5 shadow-none hover:border-gray-300 [&_[data-slot=avatar]]:[--radius:0.625rem] [&>svg]:size-3.5",
        )}
        aria-label={`${t("switch_patient")}: ${selected.name}`}
        aria-expanded={isOpen}
        disabled={!patientUserContext.patients?.length}
        onClick={() => setOpen(true)}
      >
        <SidebarUserAvatar name={selected.name} />
        <span className={cn("truncate", compact ? "font-bold" : "font-medium")}>
          {compact ? shortName(selected.name) : selected.name}
        </span>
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
