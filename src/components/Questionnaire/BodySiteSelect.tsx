import { useTranslation } from "react-i18next";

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
      <Badge
        variant="secondary"
        className={compact ? "max-w-48" : "max-w-full"}
        title={value.display}
        onClose={disabled ? undefined : () => onChange(null)}
      >
        <span className="truncate">{value.display}</span>
      </Badge>
    );
  }

  const picker = (
    <ValueSetSelect
      system={CONDITION_BODY_SITE_SYSTEM}
      placeholder={compact ? t("add_body_site") : t("select_body_site")}
      onSelect={onChange}
      disabled={disabled}
      size={compact ? "xs" : undefined}
    />
  );
  // Comboboxes are full width by default; a `w-fit` parent sizes this one to its label.
  return compact ? <div className="w-fit">{picker}</div> : picker;
}
