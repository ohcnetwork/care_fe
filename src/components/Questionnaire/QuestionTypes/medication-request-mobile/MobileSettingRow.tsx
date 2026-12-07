import { ChevronRight } from "lucide-react";
import { ReactNode } from "react";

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
  /** Without it, or when read-only, the row only shows the value. */
  onClick?: () => void;
  readOnly?: boolean;
  /** A validation error to fix, shown under the row. */
  error?: ReactNode;
  /** Something to check that isn't an error yet, shown under the row. */
  warning?: ReactNode;
}

/** One field of a medicine: its label, its value, and a tap to change it. */
export function MobileSettingRow({
  id,
  label,
  required,
  value,
  placeholder,
  sub,
  onClick,
  readOnly,
  error,
  warning,
}: MobileSettingRowProps) {
  const interactive = !!onClick && !readOnly;
  const content = (
    <>
      <ItemContent className="min-w-0 gap-0.5">
        <ItemDescription>
          {label}
          {required && (
            <span aria-hidden="true" className="text-destructive">
              {" *"}
            </span>
          )}
        </ItemDescription>
        <ItemTitle className="line-clamp-none">
          {value || (
            <span className="text-muted-foreground font-normal">
              {placeholder ?? "—"}
            </span>
          )}
        </ItemTitle>
        {sub && <ItemDescription>{sub}</ItemDescription>}
      </ItemContent>
      {interactive && (
        <ChevronRight
          aria-hidden="true"
          className="text-muted-foreground size-5 shrink-0"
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
          className="min-h-14 flex-nowrap px-1 text-left active:bg-muted"
        >
          <button
            type="button"
            id={id}
            aria-haspopup="dialog"
            aria-invalid={error ? true : undefined}
            onClick={onClick}
          >
            {content}
          </button>
        </Item>
      ) : (
        <Item size="sm" id={id} className="min-h-14 flex-nowrap px-1">
          {content}
        </Item>
      )}
      {error && <FieldError className="mx-1 mb-2">{error}</FieldError>}
      {warning && !error && (
        <p
          className={cn(
            "mx-1 mb-2 text-sm text-warning-700 dark:text-warning-400",
          )}
        >
          {warning}
        </p>
      )}
    </div>
  );
}
