import { Check } from "lucide-react";
import { KeyboardEvent, Ref } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

import {
  MEDICATION_SOURCES,
  MedicationSource,
} from "@/components/Questionnaire/QuestionTypes/useMedicationSearch";

const LABEL_KEYS: Record<MedicationSource, string> = {
  products: "products",
  starred: "starred",
  catalog: "catalog",
};

interface MedicationSourcePillsProps {
  value: MedicationSource;
  onChange: (source: MedicationSource) => void;
  ref?: Ref<HTMLDivElement>;
  size?: "default" | "lg";
  className?: string;
  /** Keep the focus where it is (the search field) on a pointer press. */
  keepFocus?: boolean;
  onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void;
}

/**
 * The source the medicine list draws from, as CareUI's source pills: one at
 * a time, the picked one ticked. Arrow keys move between them.
 */
export function MedicationSourcePills({
  value,
  onChange,
  ref,
  size = "default",
  className,
  keepFocus,
  onKeyDown,
}: MedicationSourcePillsProps) {
  const { t } = useTranslation();
  return (
    <ToggleGroup
      ref={ref}
      aria-label={t("medication_source")}
      variant="outline"
      size={size}
      spacing={2}
      value={[value]}
      // Pressing the picked pill again keeps it: one is always on.
      onValueChange={(next) => next[0] && onChange(next[0] as MedicationSource)}
      className={cn("flex-wrap", className)}
      onKeyDown={onKeyDown}
    >
      {MEDICATION_SOURCES.map((source) => (
        <ToggleGroupItem
          key={source}
          value={source}
          className="gap-2 px-4"
          onPointerDown={
            keepFocus ? (event) => event.preventDefault() : undefined
          }
        >
          {value === source && <Check aria-hidden="true" />}
          {t(LABEL_KEYS[source])}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
