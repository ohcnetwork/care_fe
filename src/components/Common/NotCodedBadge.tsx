import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { Badge } from "@/components/ui/badge";

import { Code, isOtherCode } from "@/types/base/code/code";

interface NotCodedBadgeProps {
  code: Code;
  className?: string;
  variant?: "badge" | "text";
}

/** Marks a term the clinician typed in, saved as typed without a code. */
export function NotCodedBadge({
  code,
  className,
  variant = "badge",
}: NotCodedBadgeProps) {
  const { t } = useTranslation();
  if (!isOtherCode(code)) return null;
  if (variant === "text") {
    return (
      <span className={className} title={t("not_coded_description")}>
        {t("not_coded")}
      </span>
    );
  }
  return (
    <Badge
      variant="neutral"
      size="xs"
      className={cn("shrink-0 align-middle font-normal", className)}
      title={t("not_coded_description")}
    >
      {t("not_coded")}
    </Badge>
  );
}
