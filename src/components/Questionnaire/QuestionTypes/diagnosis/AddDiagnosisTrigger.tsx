import { Plus } from "lucide-react";
import type { ComponentProps } from "react";

import { fieldTriggerLayout } from "@/components/ui/field-trigger-styles";
import { cn } from "@/lib/utils";

/**
 * The field that opens the add diagnosis picker, styled like Care UI's add
 * medication field: a primary border and plus on the field background, and a
 * primary focus ring. Pickers pass it as their trigger, so it takes their props.
 */
export function AddDiagnosisTrigger({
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
