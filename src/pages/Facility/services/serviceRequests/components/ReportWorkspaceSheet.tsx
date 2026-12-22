import { PanelRightOpen } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import type { ReportPanelControls } from "@/pluginTypes";

interface ReportWorkspaceSheetProps {
  patientName: string;
  title: string;
  renderReport: (controls: ReportPanelControls) => ReactNode;
}

export function ReportWorkspaceSheet({
  patientName,
  title,
  renderReport,
}: ReportWorkspaceSheetProps) {
  const { t } = useTranslation();
  const [reportId, selectReport] = useState<string>();
  return (
    <Sheet>
      <SheetTrigger
        render={<Button type="button" variant="outline" size="sm" />}
      >
        <PanelRightOpen data-icon="inline-start" />
        {t("report_panel_open")}
      </SheetTrigger>
      <SheetContent size="lg" className="overflow-hidden">
        <SheetHeader>
          <div className="min-w-0">
            <SheetTitle>{patientName}</SheetTitle>
            <SheetDescription className="wrap-break-word">
              {title}
            </SheetDescription>
          </div>
        </SheetHeader>
        <div className="relative min-h-0 flex-1">
          {renderReport({ reportId, selectReport })}
        </div>
      </SheetContent>
    </Sheet>
  );
}
