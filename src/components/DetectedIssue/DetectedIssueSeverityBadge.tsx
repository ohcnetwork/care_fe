import { CircleAlert, OctagonAlert, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";

import { DetectedIssueSeverity } from "@/types/emr/detectedIssue/detectedIssue";

// Red, orange and yellow follow the clinical convention for alert severity.
// Each severity also has its own icon and label, so colour is never the only cue.
export const DETECTED_ISSUE_SEVERITY_STYLES = {
  high: {
    icon: OctagonAlert,
    badge: "destructive",
    tile: "bg-red-100 text-red-700 dark:bg-red-400/15 dark:text-red-300",
    edge: "border-l-red-500",
  },
  moderate: {
    icon: TriangleAlert,
    badge: "orange",
    tile: "bg-orange-100 text-orange-700 dark:bg-orange-400/15 dark:text-orange-300",
    edge: "border-l-orange-400",
  },
  low: {
    icon: CircleAlert,
    badge: "yellow",
    tile: "bg-yellow-100 text-yellow-800 dark:bg-yellow-400/15 dark:text-yellow-300",
    edge: "border-l-yellow-400",
  },
} as const satisfies Record<DetectedIssueSeverity, unknown>;

export function DetectedIssueSeverityBadge({
  severity,
  size = "sm",
}: {
  severity: DetectedIssueSeverity;
  size?: "sm" | "md";
}) {
  const { t } = useTranslation();
  const { icon: Icon, badge } = DETECTED_ISSUE_SEVERITY_STYLES[severity];
  return (
    <Badge variant={badge} size={size}>
      <Icon aria-hidden="true" />
      <span className="sr-only">{t("severity")}: </span>
      {t(`detected_issue_severity__${severity}`)}
    </Badge>
  );
}
