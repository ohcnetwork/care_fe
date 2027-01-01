import { isSameYear, subDays, subMonths, subWeeks, subYears } from "date-fns";
import type { TFunction } from "i18next";
import { CalendarDays, Check, ChevronRight } from "lucide-react";
import { type ComponentProps, type ReactNode, useId, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { relativeDistance } from "@/components/ui/date-input-parser";
import {
  DatePickerFooter,
  useDateLabel,
} from "@/components/ui/date-picker-parts";
import {
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { Indicator } from "@/components/ui/indicator";
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@/components/ui/item";
import {
  drawerList,
  drawerListGroup,
  drawerListHeader,
  drawerListRow,
  popoverListLabel,
} from "@/components/ui/popover-list-styles";
import { Separator } from "@/components/ui/separator";

import { dateQueryString, parseLocalDate } from "@/Utils/utils";
import { cn } from "@/lib/utils";

import { OnsetDatePanel } from "./OnsetDatePanel";
import { formatOnsetDate } from "./conditionDisplay";

/*
 * The pieces of a mobile card's fields that open a nested drawer: a field
 * row, the option list a drawer shows, and the past-date picker with quick
 * picks. Shared by the diagnosis and allergy cards.
 */

/** A labelled field in the card: name on the left, value on the right. */
export function SettingRow({
  label,
  value,
  className,
  ...props
}: Omit<ComponentProps<"button">, "value"> & {
  label: string;
  value: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      className={cn(
        "flex min-h-16 w-full items-center gap-3 border-t px-1 py-2 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50 active:bg-muted/60 disabled:cursor-not-allowed disabled:opacity-60",
        className,
      )}
      {...props}
    >
      <span className="w-24 shrink-0 text-sm text-muted-foreground">
        {label}
      </span>
      <span className="min-w-0 flex-1 text-right text-base font-medium">
        {value}
      </span>
      <ChevronRight
        aria-hidden="true"
        className="size-5 shrink-0 text-muted-foreground"
      />
    </button>
  );
}

export interface DrawerOption<T extends string> {
  value: T;
  label: string;
  /** A line under the label, saying what the option means. */
  description?: string;
  /** Shown on the right, e.g. the date a quick pick stands for. */
  detail?: string;
  indicator?: ComponentProps<typeof Indicator>["tone"];
  destructive?: boolean;
}

export function OptionList<T extends string>({
  value,
  options,
  onPick,
}: {
  value?: string;
  options: readonly DrawerOption<T>[];
  onPick: (value: T) => void;
}) {
  const id = useId();
  return (
    // ItemGroup spaces small items apart; picker rows sit flush, like a menu.
    <ItemGroup role="group" className="gap-0 has-data-[size=sm]:gap-0">
      {options.map((option) => {
        const checked = option.value === value;
        return (
          <Item
            key={option.value}
            asChild
            size="sm"
            className={cn(
              // As tall as a mobile button; rows with a description grow.
              drawerListRow,
              "flex-nowrap py-2 text-left text-base active:bg-muted",
              checked && "bg-primary/5",
            )}
          >
            <button
              type="button"
              aria-pressed={checked}
              // Named by the label (and the detail), described by the line
              // under it, so the description isn't read as the name.
              aria-labelledby={
                option.description
                  ? [
                      `${id}-${option.value}-label`,
                      option.detail && `${id}-${option.value}-detail`,
                    ]
                      .filter(Boolean)
                      .join(" ")
                  : undefined
              }
              aria-describedby={
                option.description
                  ? `${id}-${option.value}-description`
                  : undefined
              }
              onClick={() => onPick(option.value)}
            >
              <ItemContent className="min-w-0 gap-0.5">
                <ItemTitle
                  id={`${id}-${option.value}-label`}
                  className={cn(
                    "text-base font-medium",
                    option.destructive && "text-destructive",
                  )}
                >
                  {option.indicator && (
                    <Indicator variant="outlined" tone={option.indicator} />
                  )}
                  {option.label}
                </ItemTitle>
                {option.description && (
                  <ItemDescription
                    id={`${id}-${option.value}-description`}
                    className={cn(option.destructive && "text-destructive")}
                  >
                    {option.description}
                  </ItemDescription>
                )}
              </ItemContent>
              {option.detail && (
                <span
                  id={`${id}-${option.value}-detail`}
                  className="text-sm whitespace-nowrap text-muted-foreground tabular-nums"
                >
                  {option.detail}
                </span>
              )}
              <Check
                aria-hidden="true"
                className={cn(
                  "size-5 shrink-0 text-primary",
                  !checked && "invisible",
                )}
              />
            </button>
          </Item>
        );
      })}
    </ItemGroup>
  );
}

/** A nested drawer's title, with the row it edits under it. */
export function PickerHeader({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <DrawerHeader showCloseButton className={drawerListHeader}>
      <DrawerTitle>{title}</DrawerTitle>
      <DrawerDescription className="text-left">{description}</DrawerDescription>
    </DrawerHeader>
  );
}

export function OptionPicker<T extends string>({
  title,
  description,
  value,
  groups,
  onPick,
}: {
  title: string;
  description: string;
  value?: string;
  /** Option groups, each after the first set apart by a border. */
  groups: { label?: string; options: readonly DrawerOption<T>[] }[];
  onPick: (value: T) => void;
}) {
  const id = useId();
  return (
    <>
      <PickerHeader title={title} description={description} />
      <div
        className={cn(
          drawerList,
          "min-h-0 overflow-y-auto pb-[calc(0.5rem+env(safe-area-inset-bottom))]",
        )}
      >
        {groups.map((group, index) => (
          <div
            key={index}
            role="group"
            aria-labelledby={group.label ? `${id}-${index}` : undefined}
            className={drawerListGroup}
          >
            {group.label && (
              <p id={`${id}-${index}`} className={popoverListLabel}>
                {group.label}
              </p>
            )}
            <OptionList value={value} options={group.options} onPick={onPick} />
          </div>
        ))}
      </div>
    </>
  );
}

/** Quick picks for a past date, valued as the API stores dates. */
export function datePresets(t: TFunction, language: string) {
  const today = new Date();
  const ago = new Intl.RelativeTimeFormat(language, { numeric: "always" });
  return [
    { label: t("today"), date: today },
    { label: t("yesterday"), date: subDays(today, 1) },
    { label: ago.format(-3, "day"), date: subDays(today, 3) },
    { label: ago.format(-1, "week"), date: subWeeks(today, 1) },
    { label: ago.format(-1, "month"), date: subMonths(today, 1) },
    { label: ago.format(-6, "month"), date: subMonths(today, 6) },
    { label: ago.format(-1, "year"), date: subYears(today, 1) },
  ].map(({ label, date }) => ({
    value: dateQueryString(date),
    label,
    date,
  }));
}

/** "4 Dec" this year, "4 Dec 2025" in any other. */
export function shortDate(date: Date, language: string) {
  return formatOnsetDate(date, language, {
    year: !isSameYear(date, new Date()),
  });
}

/** Quick picks for a past date, each date shown once on the right; "Other
 *  date" swaps them for a full date picker in the same drawer. */
export function DatePresetPicker({
  title,
  description,
  value,
  currentLabel,
  onPick,
  onClear,
  onClose,
}: {
  title: string;
  /** The row the date belongs to, under the title. */
  description: string;
  /** The date as stored, "YYYY-MM-DD". */
  value?: string;
  /** Names a chosen date that isn't a quick pick, listed so it shows as chosen. */
  currentLabel: string;
  onPick: (date: string) => void;
  /** For an optional date: a footer with the date chosen and Clear. */
  onClear?: () => void;
  /** Leaves the drawer without a new date. */
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const formatDate = useDateLabel();
  const [view, setView] = useState<"picks" | "calendar">("picks");
  const today = new Date();

  if (view === "calendar") {
    return (
      <>
        <DrawerTitle className="sr-only">{title}</DrawerTitle>
        <OnsetDatePanel
          title={title}
          value={parseLocalDate(value)}
          maxDate={today}
          onBack={() => setView("picks")}
          onClose={onClose}
          onApply={(date) => onPick(dateQueryString(date))}
        />
      </>
    );
  }

  const presets = datePresets(t, i18n.language).map(
    ({ value, label, date }) => ({
      value,
      label,
      detail: shortDate(date, i18n.language),
    }),
  );
  const current = parseLocalDate(value);
  const relative = (date: Date) => {
    const { value: amount, unit } = relativeDistance(date, today);
    return new Intl.RelativeTimeFormat(i18n.language, {
      numeric: unit === "day" ? "auto" : "always",
    }).format(amount, unit);
  };
  const options =
    value && current && !presets.some((preset) => preset.value === value)
      ? [
          {
            value,
            label: currentLabel,
            detail: shortDate(current, i18n.language),
          },
          ...presets,
        ]
      : presets;

  return (
    <>
      <PickerHeader title={title} description={description} />
      <div
        className={cn(
          drawerList,
          "min-h-0 overflow-y-auto",
          onClear ? "pb-2" : "pb-[calc(0.5rem+env(safe-area-inset-bottom))]",
        )}
      >
        <OptionList value={value} options={options} onPick={onPick} />
        <Separator className="-mx-2 my-1.5 w-auto" />
        <Button
          type="button"
          variant="ghost"
          className="h-12 w-full justify-start gap-3 px-2 text-base font-semibold"
          onClick={() => setView("calendar")}
        >
          <CalendarDays aria-hidden="true" className="size-5" />
          {t("other_date")}
          <ChevronRight
            aria-hidden="true"
            className="ms-auto size-5 text-muted-foreground"
          />
        </Button>
      </div>
      {/* As the desktop picker's footer: what's chosen, and Clear. */}
      {onClear && (
        <DatePickerFooter
          className="pb-[calc(0.75rem+env(safe-area-inset-bottom))]"
          summary={
            <span className="text-sm text-muted-foreground">
              {current
                ? t("date_picker_selected", {
                    date: formatDate(current),
                    relative: relative(current),
                  })
                : t("date_picker_future_blocked")}
            </span>
          }
        >
          <Button
            type="button"
            variant="ghost"
            disabled={!value}
            onClick={onClear}
          >
            {t("clear")}
          </Button>
        </DatePickerFooter>
      )}
    </>
  );
}
