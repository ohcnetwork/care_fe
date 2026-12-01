import { X } from "lucide-react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { Badge } from "@/components/ui/badge";

import ValueSetSelect from "@/components/Questionnaire/ValueSetSelect";

import { Code, isCodePresent } from "@/types/base/code/code";

/** The value set the backend binds `body_site` on symptoms and diagnoses to. */
export const CONDITION_BODY_SITE_SYSTEM = "system-body-site-observation";

/** One body site: a removable badge once picked, otherwise a picker.
 *  `compact` renders a small inline picker for table rows. */
export function BodySiteSelect({
  value,
  onChange,
  disabled,
  compact = false,
}: {
  value?: Code | null;
  onChange: (value: Code | null) => void;
  disabled?: boolean;
  compact?: boolean;
}) {
  const { t } = useTranslation();

  if (isCodePresent(value)) {
    return (
      <Badge variant="secondary" className="gap-1">
        {value.display}
        {!disabled && (
          <button
            type="button"
            className="rounded-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-primary-500"
            aria-label={`${t("remove")} ${value.display}`}
            onClick={() => onChange(null)}
          >
            <X className="size-3" />
          </button>
        )}
      </Badge>
    );
  }

  return (
    <ValueSetSelect
      system={CONDITION_BODY_SITE_SYSTEM}
      placeholder={compact ? t("add_body_site") : t("select_body_site")}
      onSelect={onChange}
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
}
