import { HistoryIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";

import { VisitTimeline } from "@/components/Encounter/VisitTimeline";

export function VisitTimelineSheet({ encounterId }: { encounterId: string }) {
  const { t } = useTranslation();

  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button variant="ghost" size="sm" className="h-7 px-2 text-gray-700">
          <HistoryIcon aria-hidden="true" className="size-4" />
          {t("timeline")}
        </Button>
      </SheetTrigger>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>{t("visit_timeline")}</SheetTitle>
          <SheetDescription>{t("visit_timeline_description")}</SheetDescription>
        </SheetHeader>
        <SheetBody>
          <VisitTimeline encounterId={encounterId} />
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}
