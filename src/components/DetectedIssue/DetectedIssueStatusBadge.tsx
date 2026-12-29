import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";

import { DetectedIssueStatus } from "@/types/emr/detectedIssue/detectedIssue";

const statusVariants = {
  draft: "neutral",
  active: "info",
  inactive: "success",
  not_done: "neutral",
  entered_in_error: "neutral",
} as const satisfies Record<DetectedIssueStatus, unknown>;

export function DetectedIssueStatusBadge({
  status,
  size = "sm",
}: {
  status: DetectedIssueStatus;
  size?: "sm" | "md";
}) {
  const { t } = useTranslation();
  return (
    <Badge variant={statusVariants[status]} size={size} dot>
      {t(`detected_issue_status__${status}`)}
    </Badge>
  );
}
