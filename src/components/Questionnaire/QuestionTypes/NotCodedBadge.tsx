import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { Badge } from "@/components/ui/badge";

import { Code, isOtherCode } from "@/types/base/code/code";

interface NotCodedBadgeProps {
  code: Code;
  className?: string;
}

/** Marks a term the clinician typed in, saved as typed without a code. */
export function NotCodedBadge({ code, className }: NotCodedBadgeProps) {
  const { t } = useTranslation();
  if (!isOtherCode(code)) return null;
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
