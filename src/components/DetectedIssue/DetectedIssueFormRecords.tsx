import { Link2, X } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";

import { DetectedIssuePickedRecord } from "@/components/DetectedIssue/DetectedIssueRecordPicker";

interface DetectedIssueFormRecordsProps {
  records: DetectedIssuePickedRecord[];
  disabled: boolean;
  /** Opens the record picker. */
  onLink: () => void;
  onUnlink: (record: DetectedIssuePickedRecord) => void;
}

/** The records a new issue is about, linked when it is reported. */
export function DetectedIssueFormRecords({
  records,
  disabled,
  onLink,
  onUnlink,
}: DetectedIssueFormRecordsProps) {
  const { t } = useTranslation();
  return (
    <section
      aria-label={t("detected_issue_linked_records")}
      className="space-y-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-medium">
            {t("detected_issue_linked_records")}
          </h3>
          <p className="text-sm text-muted-foreground">
            {t("detected_issue_linked_records_hint")}
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          onClick={onLink}
        >
          <Link2 aria-hidden="true" />
          {t("detected_issue_link_record")}
        </Button>
      </div>
      {records.length > 0 && (
        <ul className="divide-y divide-border rounded-md border border-border">
          {records.map((record) => (
            <li
              key={`${record.resource_type}:${record.resource_id}`}
              className="flex items-center gap-2 px-3 py-2"
            >
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium break-words">
                  {record.title}
                </p>
                <p className="text-xs text-muted-foreground">
                  {t(`referral_resource_${record.resource_type}`)}
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={disabled}
                aria-label={t("detected_issue_unlink_named_record", {
                  name: record.title,
                })}
                onClick={() => onUnlink(record)}
              >
                <X aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
