import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { PlotFlagGlyph } from "./PlotFlagGlyph";
import { flagLabelKey, type ReadingFlag } from "./referenceRange";

const CHIP = {
  abnormal: "bg-plot-abnormal-surface font-medium text-plot-abnormal-text",
  critical: "bg-plot-critical-surface font-semibold text-plot-critical-text",
} as const;

/** "High", "Critically low"…, after the reading's mark. Nothing for normal readings. */
export function PlotFlagChip({ flag }: { flag?: ReadingFlag }) {
  const { t } = useTranslation();
  if (!flag || flag.severity === "normal") return null;
  return (
    <span
      className={cn(
        "inline-flex h-[18px] items-center gap-1 rounded px-1.5 text-xs leading-4",
        CHIP[flag.severity],
      )}
    >
      <PlotFlagGlyph flag={flag} />
      {flag.interpretation?.display || t(flagLabelKey(flag))}
    </span>
  );
}
