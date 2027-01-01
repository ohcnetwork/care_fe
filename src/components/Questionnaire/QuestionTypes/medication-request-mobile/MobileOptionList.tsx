import { Check } from "lucide-react";
import { Fragment, KeyboardEvent, ReactNode, useId } from "react";

import { cn } from "@/lib/utils";

import { FieldLegend, FieldSet } from "@/components/ui/field";
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from "@/components/ui/item";
import {
  drawerListRow,
  popoverListLabel,
} from "@/components/ui/popover-list-styles";

export interface MobileOption {
  value: string;
  label: ReactNode;
  /** Shown after the label on the same line ("1-0-1 · Twice a day"); wraps when long. */
  meaning?: ReactNode;
  disabled?: boolean;
  /** Rendered under the row, e.g. the sub-options of a picked parent. */
  nested?: ReactNode;
  /** Draw the row as open (its nested options show) without marking it picked. */
  expanded?: boolean;
  /** A button beside the row, at its end (a star): outside the radio. */
  action?: ReactNode;
}

/** The checked colours of the radio Choice Card (FieldLabel with a checked control). */
export const CHECKED_ROW_CLASS =
  "border-primary bg-primary/5 dark:bg-primary/10";

interface MobileOptionListProps {
  label: string;
  /** Show the label above the rows, styled like an input's label. */
  showLabel?: boolean;
  options: MobileOption[];
  value?: string;
  onSelect: (value: string) => void;
  className?: string;
}

function moveFocus(event: KeyboardEvent<HTMLDivElement>) {
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
  const group = event.currentTarget;
  // A nested list (an option's sub-options) moves within itself; its keys
  // bubbling up here are not this list's.
  if ((event.target as Element).closest('[role="radiogroup"]') !== group) {
    return;
  }
  const radios = Array.from(
    group.querySelectorAll<HTMLButtonElement>('[role="radio"]:not(:disabled)'),
  ).filter((radio) => radio.closest('[role="radiogroup"]') === group);
  const index = radios.indexOf(event.target as HTMLButtonElement);
  if (index < 0) return;
  event.preventDefault();
  const next =
    event.key === "Home"
      ? 0
      : event.key === "End"
        ? radios.length - 1
        : (index + (event.key === "ArrowDown" ? 1 : -1) + radios.length) %
          radios.length;
  radios[next]?.focus();
}

/**
 * Single-choice rows for drawers: at least 48px tall, the value and its
 * meaning on one line. Only the picked row is bordered; the others keep the
 * Item's transparent border, so picking doesn't shift anything.
 */
export function MobileOptionList({
  label,
  showLabel = false,
  options,
  value,
  onSelect,
  className,
}: MobileOptionListProps) {
  const legendId = useId();
  const enabled = options.filter((option) => !option.disabled);
  const tabStop =
    enabled.find((option) => option.value === value)?.value ??
    enabled[0]?.value;

  const list = (
    <div
      role="radiogroup"
      aria-label={showLabel ? undefined : label}
      aria-labelledby={showLabel ? legendId : undefined}
      data-slot="radio-group"
      className={cn("flex flex-col gap-0.5", className)}
      onKeyDown={moveFocus}
    >
      {options.map((option) => {
        const checked = option.value === value;
        return (
          <Fragment key={option.value}>
            <div className="relative">
              <Item
                asChild
                size="sm"
                className={cn(
                  drawerListRow,
                  "flex-nowrap text-left",
                  option.action && "pe-14",
                  checked && CHECKED_ROW_CLASS,
                  !option.disabled && "active:bg-muted",
                  option.disabled && "opacity-50",
                )}
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  aria-expanded={option.nested ? !!option.expanded : undefined}
                  disabled={option.disabled}
                  tabIndex={option.value === tabStop ? 0 : -1}
                  onClick={() => onSelect(option.value)}
                >
                  <ItemContent className="min-w-0 flex-row flex-wrap items-baseline gap-x-2 gap-y-0">
                    <ItemTitle className="line-clamp-none">
                      {option.label}
                    </ItemTitle>
                    {option.meaning && (
                      <ItemDescription>{option.meaning}</ItemDescription>
                    )}
                  </ItemContent>
                  <Check
                    aria-hidden="true"
                    className={cn(
                      "text-primary size-5 shrink-0",
                      !checked && "invisible",
                    )}
                  />
                </button>
              </Item>
              {option.action && (
                <div className="absolute end-1 top-1/2 -translate-y-1/2">
                  {option.action}
                </div>
              )}
            </div>
            {option.nested}
          </Fragment>
        );
      })}
    </div>
  );

  if (!showLabel) return list;
  return (
    <FieldSet className="gap-0">
      <FieldLegend
        id={legendId}
        variant="label"
        className={cn(popoverListLabel, "mb-0 data-[variant=label]:text-xs")}
      >
        {label}
      </FieldLegend>
      {list}
    </FieldSet>
  );
}
