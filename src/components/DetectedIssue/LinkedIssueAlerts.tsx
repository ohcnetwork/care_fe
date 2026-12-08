import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { DETECTED_ISSUE_SEVERITY_STYLES } from "@/components/DetectedIssue/detectedIssueSeverity";

import { DetectedIssueRead } from "@/types/emr/detectedIssue/detectedIssue";

interface LinkedIssueAlertsProps {
  /** The open issues that link the record, most severe first. */
  issues?: readonly DetectedIssueRead[];
  onOpen: (issueId: string) => void;
  className?: string;
}

/**
 * The open detected issues of one record of a list, for example a medication
 * order. Each alert opens its issue. Renders nothing for a record without one.
 */
export function LinkedIssueAlerts({
  issues,
  onOpen,
  className,
}: LinkedIssueAlertsProps) {
  const { t } = useTranslation();
  if (!issues?.length) return null;
  return (
    <ul
      aria-label={t("detected_issues")}
      className={cn("flex min-w-0 flex-wrap gap-1", className)}
    >
      {issues.map((issue) => {
        const { icon: Icon, tile } =
          DETECTED_ISSUE_SEVERITY_STYLES[issue.severity];
        return (
          <li key={issue.id} className="min-w-0">
            <button
              type="button"
              onClick={() => onOpen(issue.id)}
              title={issue.detail ?? undefined}
              className={cn(
                "inline-flex min-h-8 max-w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-xs font-medium outline-none transition-[filter] hover:brightness-95 focus-visible:ring-[3px] focus-visible:ring-ring/50",
                tile,
              )}
            >
              <Icon aria-hidden="true" className="size-3.5 shrink-0" />
              <span className="min-w-0 break-words">
                {t(`detected_issue_category__${issue.category}`)}
              </span>
              {/* The icon and the colour show the severity; this says it. */}
              <span className="sr-only">
                {t(`detected_issue_severity__${issue.severity}`)}
              </span>
              {issue.status === "draft" && (
                <span className="shrink-0 font-normal">
                  {t("detected_issue_status__draft")}
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
