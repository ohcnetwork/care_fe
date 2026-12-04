import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";

import ValueSetSelect from "@/components/Questionnaire/ValueSetSelect";

import { Code, isCodePresent } from "@/types/base/code/code";

/** The value set the backend binds `body_site` on symptoms and diagnoses to. */
export const CONDITION_BODY_SITE_SYSTEM = "system-body-site-observation";

/** One body site. When `clearable`, a picked site shows as a removable badge;
 *  otherwise the picker shows it and picking another replaces it.
 *  `compact` renders a small inline picker for table rows. */
export function BodySiteSelect({
  value,
  onChange,
  disabled,
  compact = false,
  clearable = true,
  open,
  onOpenChange,
  modal,
}: {
  value?: Code | null;
  onChange: (value: Code | null) => void;
  disabled?: boolean;
  compact?: boolean;
  /** The backend keeps a saved site when an update sends `null`, so saved
   *  records pass false: their site can be changed but not removed. */
  clearable?: boolean;
  /** Controls the picker, e.g. to open it as soon as a row is added. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** See `ValueSetSelect`'s `modal`. */
  modal?: boolean;
}) {
  const { t } = useTranslation();
  const site = isCodePresent(value) ? value : undefined;

  if (site && clearable) {
    return (
      <Badge
        variant="secondary"
        className={compact ? "max-w-48" : "max-w-full"}
        title={site.display}
        onClose={disabled ? undefined : () => onChange(null)}
      >
        <span className="truncate">{site.display}</span>
      </Badge>
    );
  }

  const picker = (
    <ValueSetSelect
      system={CONDITION_BODY_SITE_SYSTEM}
      value={site}
      placeholder={compact ? t("add_body_site") : t("select_body_site")}
      onSelect={onChange}
      disabled={disabled}
      size={compact ? "xs" : undefined}
      open={open}
      onOpenChange={onOpenChange}
      modal={modal}
    />
  );
  // Comboboxes are full width by default; a `w-fit` parent sizes this one to
  // its label, capped so a long site name truncates instead of widening rows.
  return compact ? <div className="w-fit max-w-48">{picker}</div> : picker;
}
