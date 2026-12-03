import { ArrowDown, ArrowUp, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import type { ReadingFlag } from "./referenceRange";

const CHIP = {
  abnormal:
    "bg-warning-100 text-warning-900 dark:bg-warning-900/40 dark:text-warning-200",
  critical:
    "bg-danger-100 text-danger-900 dark:bg-danger-900/40 dark:text-danger-200",
} as const;

function flagKey(flag: ReadingFlag) {
  if (flag.severity === "critical") {
    if (flag.direction === "high") return "plot_flag_critical_high";
    if (flag.direction === "low") return "plot_flag_critical_low";
    return "plot_flag_critical";
  }
  if (flag.direction === "high") return "plot_flag_high";
  if (flag.direction === "low") return "plot_flag_low";
  return "plot_flag_abnormal";
}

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
        "inline-flex items-center gap-0.5 rounded px-1.5 py-px text-xs font-medium",
        CHIP[flag.severity],
      )}
    >
      <Icon className="size-3" aria-hidden="true" />
      {flag.interpretation?.display || t(flagKey(flag))}
    </span>
  );
}
