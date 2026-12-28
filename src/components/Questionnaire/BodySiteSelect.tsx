import { ChevronDown } from "lucide-react";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  fieldTriggerLayout,
  fieldTriggerSurface,
  triggerFocus,
} from "@/components/ui/field-trigger-styles";

import ValueSetSelect from "@/components/Questionnaire/ValueSetSelect";

import { cn } from "@/lib/utils";
import { Code, isCodePresent } from "@/types/base/code/code";

/** The value set the backend binds `body_site` on symptoms and diagnoses to. */
export const CONDITION_BODY_SITE_SYSTEM = "system-body-site-observation";

/** One body site. When `clearable`, a picked site shows as a removable badge;
 *  otherwise the picker shows it and picking another replaces it.
 *  `compact` renders a small inline picker for table rows. `field` shows the
 *  site in a select-like field, and with `trigger` that element opens the
 *  picker as a drawer at every width. In both, a clearable site is cleared
 *  from the picker's footer. */
export function BodySiteSelect({
  value,
  onChange,
  disabled,
  compact = false,
  clearable = true,
  open,
  onOpenChange,
  modal,
  trigger,
  field = false,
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
  /** Opens the picker in place of the field, e.g. a row in a mobile card. */
  trigger?: ReactNode;
  /** A full-width field that shows the site, as a select does. */
  field?: boolean;
}) {
  const { t } = useTranslation();
  const site = isCodePresent(value) ? value : undefined;
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);

  const isOpen = open ?? uncontrolledOpen;
  const setOpen = onOpenChange ?? setUncontrolledOpen;
  // A clearable site is cleared from the picker's footer, after its hints.
  const clearAction = clearable && site && (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      // A touch-sized target in the mobile drawer, where it stands alone.
      className="text-muted-foreground max-sm:h-11"
      // Found by the diagnosis table, whose Tab moves from the search to it.
      data-slot="body-site-clear"
      // Enter presses this button; the picker's list would take it to pick
      // its highlighted option.
      onKeyDown={(event) => {
        if (event.key === "Enter") event.stopPropagation();
      }}
      onClick={() => {
        onChange(null);
        setOpen(false);
      }}
    >
      {t("clear")}
    </Button>
  );

  if (trigger || field) {
    return (
      <ValueSetSelect
        system={CONDITION_BODY_SITE_SYSTEM}
        value={site}
        placeholder={t("select_body_site")}
        title={t("body_site")}
        onSelect={onChange}
        open={isOpen}
        onOpenChange={setOpen}
        modal={modal}
        compactList
        drawerOnly={!!trigger}
        trigger={
          trigger ?? (
            // Looks and focuses like the Select triggers beside it.
            <button
              type="button"
              role="combobox"
              disabled={disabled}
              className={cn(
                fieldTriggerLayout,
                fieldTriggerSurface,
                triggerFocus,
                "w-full min-w-0 justify-between font-normal",
              )}
            >
              <span
                className={cn(
                  "truncate",
                  !site && "text-placeholder-foreground",
                )}
              >
                {site?.display ?? t("add_body_site")}
              </span>
              <ChevronDown
                aria-hidden="true"
                className="size-4 shrink-0 text-muted-foreground"
              />
            </button>
          )
        }
        footerAction={clearAction}
      />
    );
  }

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
      compactList
    />
  );
  // Comboboxes are full width by default; a `w-fit` parent sizes this one to
  // its label, capped so a long site name truncates instead of widening rows.
  return compact ? <div className="w-fit max-w-48">{picker}</div> : picker;
}
