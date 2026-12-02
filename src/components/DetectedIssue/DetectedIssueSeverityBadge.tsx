import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";

import { DETECTED_ISSUE_SEVERITY_STYLES } from "@/components/DetectedIssue/detectedIssueSeverity";

import { DetectedIssueSeverity } from "@/types/emr/detectedIssue/detectedIssue";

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
