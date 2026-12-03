import { ArrowDown, ArrowUp, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { flagLabelKey, type ReadingFlag } from "./referenceRange";

const CHIP = {
  abnormal:
    "bg-warning-100 text-warning-900 dark:bg-warning-900/40 dark:text-warning-200",
  critical:
    "bg-danger-100 text-danger-900 dark:bg-danger-900/40 dark:text-danger-200",
} as const;

/** "High", "Critically low"…, with an arrow for the direction. Nothing for normal readings. */
export function PlotFlagChip({ flag }: { flag?: ReadingFlag }) {
  const { t } = useTranslation();
  if (!flag || flag.severity === "normal") return null;
  const Icon =
    flag.direction === "high"
      ? ArrowUp
      : flag.direction === "low"
        ? ArrowDown
        : TriangleAlert;
  return (
    <span
      className={cn(
        "inline-flex h-[18px] items-center gap-0.5 rounded px-1.5 text-xs leading-4 font-medium",
        CHIP[flag.severity],
      )}
    >
      <Icon className="size-3" aria-hidden="true" />
      {flag.interpretation?.display || t(flagLabelKey(flag))}
    </span>
  );
}
