import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { Indicator, type IndicatorTone } from "@/components/ui/indicator";
import { popoverListRowHeight } from "@/components/ui/popover-list-styles";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import { CATEGORY_ICONS } from "@/components/Patient/allergy/list";

import { cn } from "@/lib/utils";
import { type Code, clinicalCodeKey } from "@/types/base/code/code";
import {
  ALLERGY_CATEGORY,
  ALLERGY_CLINICAL_STATUS,
  ALLERGY_CRITICALITY,
  ALLERGY_VERIFICATION_STATUS,
  type AllergyCategory,
  type AllergyClinicalStatus,
  type AllergyIntoleranceRequest,
  type AllergyVerificationStatus,
} from "@/types/emr/allergyIntolerance/allergyIntolerance";

export const ALLERGY_STATUS_TONE: Record<AllergyClinicalStatus, IndicatorTone> =
  {
    active: "primary",
    inactive: "neutral",
    resolved: "success",
  };

/** A row's key: its id once saved; until then its code, which is unique
 *  among the rows (a duplicate pick is refused). */
export function allergyKey(
  allergy: Pick<AllergyIntoleranceRequest, "id" | "code">,
) {
  return allergy.id ?? `new:${allergy.code.system}|${allergy.code.code}`;
}

/** The row that picking `code` would duplicate, if any (a record entered
 *  in error can be added again). */
export function findDuplicateAllergy(
  allergies: AllergyIntoleranceRequest[],
  code: Code,
) {
  return allergies.find(
    (a) =>
      a.verification_status !== "entered_in_error" &&
      clinicalCodeKey(a.code) === clinicalCodeKey(code),
  );
}

/** How long a row stays lit before fading back. */
export const ROW_FLASH_MS = 1500;
const ROW_FADE_MS = 1000;

/** A row lit up to draw the eye (a just-changed or re-picked allergy): on
 *  at once, then fading back once `flashing` turns off. The fade applies
 *  only then, so the row's other tints (active, hover) still change at once. */
export function useRowFlashClassName(flashing: boolean) {
  const [fading, setFading] = useState(false);
  const [wasFlashing, setWasFlashing] = useState(flashing);
  if (flashing !== wasFlashing) {
    setWasFlashing(flashing);
    setFading(!flashing);
  }
  useEffect(() => {
    if (!fading) return;
    const timer = setTimeout(() => setFading(false), ROW_FADE_MS);
    return () => clearTimeout(timer);
  }, [fading]);
  if (flashing) return "bg-primary-100! dark:bg-primary-400/15!";
  return fading ? "transition-colors duration-1000" : undefined;
}

/** The category's icon with its name, so the type reads without hovering. */
export function CategoryLabel({ category }: { category: AllergyCategory }) {
  const { t } = useTranslation();
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <span aria-hidden="true" className="flex shrink-0">
        {CATEGORY_ICONS[category]}
      </span>
      <span className="truncate">{t(category)}</span>
    </span>
  );
}

export function StatusLabel({ status }: { status: AllergyClinicalStatus }) {
  const { t } = useTranslation();
  return (
    <span className="inline-flex items-center gap-1.5">
      <Indicator variant="outlined" tone={ALLERGY_STATUS_TONE[status]} />
      {t(status)}
    </span>
  );
}

interface FieldSelectProps<T> {
  value?: T;
  onChange: (value: T) => void;
  disabled?: boolean;
  /** The field's label element; the trigger is named "<label> <value>". */
  labelId: string;
}

/** A new row's category starts unset and asks for one; a saved record's
 *  can't change, so the host disables it. */
export function CategorySelect({
  value,
  onChange,
  disabled,
  labelId,
  invalid,
  open,
  onOpenChange,
}: FieldSelectProps<AllergyCategory> & {
  invalid?: boolean;
  open?: boolean;
  /** `escaped`: closed with Esc, wherever focus was. */
  onOpenChange?: (open: boolean, escaped: boolean) => void;
}) {
  const { t } = useTranslation();
  return (
    <Select<AllergyCategory>
      modal={false}
      value={value ?? null}
      onValueChange={(category) => category && onChange(category)}
      disabled={disabled}
      open={open}
      onOpenChange={(next, details) =>
        onOpenChange?.(next, details.reason === "escape-key")
      }
    >
      <SelectTrigger
        data-field="category"
        className="w-full"
        aria-labelledby={`${labelId} ${labelId}-value`}
        aria-invalid={invalid || undefined}
      >
        <SelectValue id={`${labelId}-value`}>
          {(category: AllergyCategory | null) =>
            category ? (
              <CategoryLabel category={category} />
            ) : (
              t("choose_category")
            )
          }
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {ALLERGY_CATEGORY.map((category) => (
            <SelectItem
              key={category}
              value={category}
              textValue={t(category)}
              className={popoverListRowHeight}
            >
              <CategoryLabel category={category} />
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}

export function StatusSelect({
  value,
  onChange,
  disabled,
  labelId,
}: FieldSelectProps<AllergyClinicalStatus>) {
  const { t } = useTranslation();
  return (
    <Select<AllergyClinicalStatus>
      modal={false}
      value={value ?? null}
      onValueChange={(status) => status && onChange(status)}
      disabled={disabled}
    >
      <SelectTrigger
        className="w-full"
        aria-labelledby={`${labelId} ${labelId}-value`}
      >
        <SelectValue id={`${labelId}-value`}>
          {(status: AllergyClinicalStatus | null) =>
            status && <StatusLabel status={status} />
          }
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {ALLERGY_CLINICAL_STATUS.map((status) => (
            <SelectItem
              key={status}
              value={status}
              textValue={t(status)}
              className={popoverListRowHeight}
            >
              <StatusLabel status={status} />
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}

export function CriticalitySelect({
  value,
  onChange,
  disabled,
  labelId,
}: FieldSelectProps<string>) {
  const { t } = useTranslation();
  return (
    <Select<string>
      modal={false}
      value={value ?? null}
      onValueChange={(criticality) => criticality && onChange(criticality)}
      disabled={disabled}
    >
      <SelectTrigger
        className="w-full"
        aria-labelledby={`${labelId} ${labelId}-value`}
      >
        <SelectValue id={`${labelId}-value`}>
          {(criticality: string | null) => criticality && t(criticality)}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {ALLERGY_CRITICALITY.map((criticality) => (
            <SelectItem
              key={criticality}
              value={criticality}
              textValue={t(criticality)}
              className={popoverListRowHeight}
            >
              {t(criticality)}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}

export const ALLERGY_VERIFICATION_ORDER = (
  Object.keys(ALLERGY_VERIFICATION_STATUS) as AllergyVerificationStatus[]
).filter((status) => status !== "entered_in_error");

/** Only a saved record can be marked entered in error, set apart below. */
export function VerificationSelect({
  value,
  onChange,
  disabled,
  labelId,
  saved,
}: FieldSelectProps<AllergyVerificationStatus> & { saved: boolean }) {
  const { t } = useTranslation();
  const label = (status: AllergyVerificationStatus) => t(status);
  return (
    <Select<AllergyVerificationStatus>
      modal={false}
      value={value ?? null}
      onValueChange={(status) => status && onChange(status)}
      disabled={disabled}
    >
      <SelectTrigger
        className="w-full"
        aria-labelledby={`${labelId} ${labelId}-value`}
      >
        <SelectValue id={`${labelId}-value`}>
          {(status: AllergyVerificationStatus | null) =>
            status && label(status)
          }
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {ALLERGY_VERIFICATION_ORDER.map((status) => (
            <SelectItem
              key={status}
              value={status}
              textValue={label(status)}
              className={popoverListRowHeight}
            >
              {label(status)}
            </SelectItem>
          ))}
        </SelectGroup>
        {saved && (
          <SelectGroup>
            <SelectItem
              value="entered_in_error"
              textValue={label("entered_in_error")}
              className={cn(
                popoverListRowHeight,
                "text-destructive focus:text-destructive",
              )}
            >
              {label("entered_in_error")}
            </SelectItem>
          </SelectGroup>
        )}
      </SelectContent>
    </Select>
  );
}
