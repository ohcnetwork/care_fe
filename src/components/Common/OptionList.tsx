import { Check } from "lucide-react";
import { type ComponentProps, type ReactNode, useId } from "react";

import { Indicator } from "@/components/ui/indicator";
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@/components/ui/item";
import { drawerListRow } from "@/components/ui/popover-list-styles";

import { cn } from "@/lib/utils";

export interface Option<T extends string> {
  value: T;
  label: string;
  /** A line under the label, saying what the option means. */
  description?: ReactNode;
  /** Shown on the right, e.g. the date a quick pick stands for. */
  detail?: string;
  indicator?: ComponentProps<typeof Indicator>["tone"];
  destructive?: boolean;
}

/**
 * A drawer picker's options, as full-width rows that pick on tap: the
 * chosen one is tinted and ends in a check.
 */
export function OptionList<T extends string>({
  value,
  options,
  onPick,
}: {
  value?: string;
  options: readonly Option<T>[];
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
              <ItemContent className="min-w-0 gap-0.5 wrap-anywhere">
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
