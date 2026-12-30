import type { ReactElement, ReactNode } from "react";

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";

interface ReportWorkspaceSheetProps {
  patientName: string;
  title: string;
  trigger: ReactElement;
  onClose: () => void;
  children: ReactNode;
}

export function ReportWorkspaceSheet({
  patientName,
  title,
  trigger,
  onClose,
  children,
}: ReportWorkspaceSheetProps) {
  return (
    <Sheet
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetTrigger render={trigger} />
      <SheetContent size="lg" className="overflow-hidden">
        <SheetHeader>
          <div className="min-w-0">
            <SheetTitle>{patientName}</SheetTitle>
            <SheetDescription className="wrap-break-word">
              {title}
            </SheetDescription>
          </div>
        </SheetHeader>
        <div className="relative min-h-0 flex-1">{children}</div>
      </SheetContent>
    </Sheet>
  );
}
