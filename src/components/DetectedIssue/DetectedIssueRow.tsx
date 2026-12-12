import { ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { DETECTED_ISSUE_SEVERITY_STYLES } from "@/components/DetectedIssue/detectedIssueSeverity";
import { DetectedIssueSeverityBadge } from "@/components/DetectedIssue/DetectedIssueSeverityBadge";
import { DetectedIssueStatusBadge } from "@/components/DetectedIssue/DetectedIssueStatusBadge";

import { DetectedIssueRead } from "@/types/emr/detectedIssue/detectedIssue";
import { hasMarkdownContent, markdownToPlainText } from "@/Utils/markdown";
import { formatDateTime, formatName, relativeDate } from "@/Utils/utils";

interface DetectedIssueRowProps {
  issue: DetectedIssueRead;
  selected?: boolean;
  onSelect: (issue: DetectedIssueRead) => void;
}

/** One issue in a list: what it is, how severe, and who raised it when. */
export function DetectedIssueRow({
  issue,
  selected = false,
  onSelect,
}: DetectedIssueRowProps) {
  const { t } = useTranslation();
  const {
    icon: Icon,
    tile,
    edge,
  } = DETECTED_ISSUE_SEVERITY_STYLES[issue.severity];
  // The note is markdown. A row is a button: it shows the note's text only,
  // so that the note's links do not nest in it.
  const note =
    issue.note && hasMarkdownContent(issue.note)
      ? markdownToPlainText(issue.note)
      : "";
  return (
    <button
      type="button"
      aria-current={selected ? "true" : undefined}
      onClick={() => onSelect(issue)}
      className={cn(
        "group flex min-h-14 w-full min-w-0 items-center gap-3 border-l-4 bg-background px-3 py-2.5 text-left outline-none transition-colors hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset",
        edge,
        selected && "bg-muted ring-1 ring-border ring-inset hover:bg-muted",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "flex size-9 shrink-0 items-center justify-center rounded-md",
          tile,
        )}
      >
        <Icon className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold break-words text-foreground">
          {t(`detected_issue_category__${issue.category}`)}
        </span>
        {note && (
          <span className="mt-0.5 line-clamp-2 text-xs break-words text-muted-foreground">
            {note}
          </span>
        )}
        <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
          <DetectedIssueSeverityBadge severity={issue.severity} />
          {issue.status !== "active" && (
            <DetectedIssueStatusBadge status={issue.status} />
          )}
          <span className="text-xs text-muted-foreground">
            {issue.created_by
              ? t("detected_issue_raised_by", {
                  name: formatName(issue.created_by),
                })
              : t("detected_issue_raised")}
            {" · "}
            <time
              dateTime={issue.created_date}
              title={formatDateTime(issue.created_date)}
            >
              {relativeDate(issue.created_date)}
            </time>
          </span>
        </span>
      </span>
      <ChevronRight
        aria-hidden="true"
        className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
      />
    </button>
  );
}
