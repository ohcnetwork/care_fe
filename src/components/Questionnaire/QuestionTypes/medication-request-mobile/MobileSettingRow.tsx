import { ChevronRight } from "lucide-react";
import { ReactNode, useId } from "react";

import { cn } from "@/lib/utils";

import { FieldError } from "@/components/ui/field";
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from "@/components/ui/item";
import { Separator } from "@/components/ui/separator";

interface MobileSettingRowProps {
  id?: string;
  label: string;
  required?: boolean;
  /** Leave empty to show the placeholder. */
  value?: ReactNode;
  placeholder?: string;
  sub?: ReactNode;
  /**
   * The label above and the value under it, for a value that runs long
   * (a few instructions, a coded route and site).
   */
  stacked?: boolean;
  /** Without it, or when read-only, the row only shows the value. */
  onClick?: () => void;
  readOnly?: boolean;
  /** A validation error to fix, shown under the row. */
  error?: ReactNode;
  /** Something to check that isn't an error yet, shown under the row. */
  warning?: ReactNode;
}

/**
 * One field of a medicine on one line, to scan down: its label at the start,
 * its value at the end (with what it means after it), and a tap to change it.
 */
export function MobileSettingRow({
  id,
  label,
  required,
  value,
  placeholder,
  sub,
  stacked,
  onClick,
  readOnly,
  error,
  warning,
}: MobileSettingRowProps) {
  const interactive = !!onClick && !readOnly;
  const errorId = useId();
  const content = (
    <>
      {/* The label at the start, the value at the end, wrapping onto more
          lines beside the label when it is long ("Structure of left
          supraclavicular lymph node"). */}
      <ItemContent
        className={cn(
          "min-w-0",
          stacked ? "gap-1" : "flex-row items-center justify-between gap-4",
        )}
      >
        <ItemDescription className={cn(!stacked && "max-w-1/2 shrink-0")}>
          {label}
          {required && (
            <span aria-hidden="true" className="text-destructive">
              {" *"}
            </span>
          )}
        </ItemDescription>
        {/* The value and what it means on one line ("1-1-1 Thrice a day");
            a meaning too long for it goes under, whole. */}
        <div
          className={cn(
            "flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 gap-y-0.5",
            !stacked && "justify-end text-end",
          )}
        >
          <ItemTitle
            className={cn(
              "line-clamp-none max-w-full min-w-0 wrap-break-word",
              !stacked && "justify-end",
            )}
          >
            {value || (
              <span className="text-muted-foreground font-normal">
                {placeholder ?? "—"}
              </span>
            )}
          </ItemTitle>
          {sub && <ItemDescription>{sub}</ItemDescription>}
        </div>
      </ItemContent>
      {interactive && (
        <ChevronRight
          aria-hidden="true"
          className="text-muted-foreground size-5 shrink-0 self-center"
        />
      )}
    </>
  );

  return (
    <div className="flex flex-col">
      <Separator />
      {interactive ? (
        <Item
          asChild
          size="sm"
          // Its text starts where the card's title and dose steps do.
          className="min-h-12 flex-nowrap px-0 text-start active:bg-muted"
        >
          <button
            type="button"
            id={id}
            aria-haspopup="dialog"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            onClick={onClick}
          >
            {content}
          </button>
        </Item>
      ) : (
        <Item size="sm" id={id} className="min-h-12 flex-nowrap px-0">
          {content}
        </Item>
      )}
      {error && (
        <FieldError id={errorId} className="mb-2">
          {error}
        </FieldError>
      )}
      {warning && !error && (
        <p
          className={cn("mb-2 text-sm text-warning-700 dark:text-warning-400")}
        >
          {warning}
        </p>
      )}
    </div>
  );
}
