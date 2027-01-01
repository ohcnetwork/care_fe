import { useTranslation } from "react-i18next";

import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

export type DoseMode = "single" | "range";

interface DoseModeTabsProps {
  value: DoseMode;
  onChange: (mode: DoseMode) => void;
  /**
   * Atop a field's list: out of the Tab order, so Tab goes on to the next
   * field (the field keeps the focus either way).
   */
  inField?: boolean;
}

/**
 * The Single dose / Dose range switch, as the mobile dose drawer has, atop
 * the dose field's list: switching swaps what is under it and nothing else
 * moves. From the keyboard, a range is typed in the field ("10-12").
 */
export function DoseModeTabs({ value, onChange, inField }: DoseModeTabsProps) {
  const { t } = useTranslation();
  const triggerProps = {
    tabIndex: inField ? -1 : undefined,
    // Keeps the focus where the dose is typed.
    onMouseDown: (event: React.MouseEvent) => event.preventDefault(),
  };
  return (
    <div className="border-b p-1.5">
      <Tabs
        value={value}
        onValueChange={(next) => {
          if (next !== value) onChange(next as DoseMode);
        }}
      >
        <TabsList className="w-full">
          <TabsTrigger value="single" {...triggerProps}>
            {t("single_dose")}
          </TabsTrigger>
          <TabsTrigger value="range" {...triggerProps}>
            {t("dose_range")}
          </TabsTrigger>
        </TabsList>
      </Tabs>
    </div>
  );
}
