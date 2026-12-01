import { X } from "lucide-react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { Badge } from "@/components/ui/badge";

import ValueSetSelect from "@/components/Questionnaire/ValueSetSelect";

import { Code } from "@/types/base/code/code";

/** Picks several codes from one value set; each shows as a removable badge.
 *  `compact` keeps badges and a small picker on one wrapping line, for table rows. */
export function CodeListInput({
  system,
  codes,
  onChange,
  placeholder,
  disabled,
  compact = false,
}: {
  system: string;
  codes: Code[];
  onChange: (codes: Code[]) => void;
  placeholder: string;
  disabled?: boolean;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const badges = codes.map((code) => (
    <Badge key={code.code} variant="secondary" className="gap-1">
      {code.display}
      {!disabled && (
        <button
          type="button"
          aria-label={`${t("remove")} ${code.display}`}
          onClick={() => onChange(codes.filter((c) => c.code !== code.code))}
        >
          <X className="size-3" />
        </button>
      )}
    </Badge>
  ));
  const select = (
    <ValueSetSelect
      system={system}
      placeholder={placeholder}
      onSelect={(code) => {
        if (!codes.some((c) => c.code === code.code)) {
          onChange([...codes, code]);
        }
      }}
      disabled={disabled}
      // Only override when compact: a className replaces the trigger's default.
      // `w-auto!` beats the global full-width rule for comboboxes.
      {...(compact && {
        className: cn(
          "w-auto! h-6 px-2 text-xs font-normal text-gray-600 border-dashed border-gray-300 shadow-none",
        ),
      })}
    />
  );

  return (
    <div
      className={cn(
        compact ? "flex flex-wrap items-center gap-1" : "space-y-2",
      )}
    >
      {compact
        ? badges
        : codes.length > 0 && (
            <div className="flex flex-wrap gap-1">{badges}</div>
          )}
      {select}
    </div>
  );
}
