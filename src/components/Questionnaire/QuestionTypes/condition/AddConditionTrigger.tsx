import { type LucideIcon, Plus } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

import { fieldTriggerLayout } from "@/components/ui/field-trigger-styles";
import { cn } from "@/lib/utils";

/**
 * The field that opens the add diagnosis (or symptom) picker, styled like
 * Care UI's add medication field: a primary border and plus on the field
 * background, and a primary focus ring. Pickers pass it as their trigger, so
 * it takes their props.
 */
export function AddConditionTrigger({
  label,
  className,
  ...props
}: ComponentProps<"button"> & { label: string }) {
  return (
    <button
      type="button"
      role="combobox"
      {...props}
      className={cn(
        fieldTriggerLayout,
        "w-full min-w-0 justify-start gap-2 rounded-md border border-primary bg-background font-normal text-placeholder-foreground shadow-sm transition-colors outline-none",
        "hover:bg-muted-background/50 aria-expanded:bg-muted-background/50",
        "focus-visible:border-primary focus-visible:ring-3 focus-visible:ring-primary/30",
        "disabled:pointer-events-none disabled:opacity-50",
        className,
      )}
    >
      <Plus aria-hidden="true" className="size-4 shrink-0 text-primary" />
      <span className="truncate">{label}</span>
    </button>
  );
}

/**
 * The same field as a search input (desktop): the add field and the search
 * are one, with the results listed under it. Frames the picker's input.
 */
export function AddConditionField({
  id,
  icon: Icon = Plus,
  children,
}: {
  /** On the frame: the picker's input carries an id of its own. */
  id?: string;
  /** The lead icon; a search narrowed by a filter shows a search icon. */
  icon?: LucideIcon;
  children: ReactNode;
}) {
  return (
    <div
      id={id}
      className={cn(
        fieldTriggerLayout,
        "flex w-full min-w-0 gap-2 rounded-md border border-primary bg-background shadow-sm transition-colors",
        "hover:bg-muted-background/50",
        "focus-within:ring-3 focus-within:ring-primary/30",
        "has-disabled:pointer-events-none has-disabled:opacity-50",
      )}
    >
      <Icon aria-hidden="true" className="size-4 shrink-0 text-primary" />
      {children}
    </div>
  );
}
