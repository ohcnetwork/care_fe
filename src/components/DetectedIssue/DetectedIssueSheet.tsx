import { useTranslation } from "react-i18next";

import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

import { DetectedIssueDetail } from "@/components/DetectedIssue/DetectedIssueDetail";

interface DetectedIssueSheetProps {
  patientId: string;
  /** The encounter on screen. An issue of another encounter closes the sheet. */
  encounterId: string;
  /** The issue on show; the sheet is closed without one. */
  issueId?: string;
  /** The encounter's facility, for the record picker. */
  facilityId: string;
  canWrite: boolean;
  onClose: () => void;
}

/** One issue in a side sheet, for screens with no room for a detail pane. */
export function DetectedIssueSheet({
  patientId,
  encounterId,
  issueId,
  facilityId,
  canWrite,
  onClose,
}: DetectedIssueSheetProps) {
  const { t } = useTranslation();
  return (
    <Sheet
      open={!!issueId}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent size="lg">
        <SheetHeader>
          <SheetTitle>{t("detected_issue")}</SheetTitle>
          <SheetDescription className="sr-only">
            {t("detected_issue_sheet_description")}
          </SheetDescription>
        </SheetHeader>
        <SheetBody>
          {issueId && (
            <DetectedIssueDetail
              key={issueId}
              patientId={patientId}
              encounterId={encounterId}
              issueId={issueId}
              facilityId={facilityId}
              canWrite={canWrite}
              onOtherEncounter={onClose}
            />
          )}
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}
