import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Trash2,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";

interface ConfigItemCardProps {
  title: string;
  summary?: string;
  index: number;
  count: number;
  onMove: (offset: -1 | 1) => void;
  onRemove: () => void;
  /** The last item of a list that needs one cannot be removed. */
  canRemove: boolean;
  disabled?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}

/** One item of a list in widget settings: a header to open it, reorder or remove it. */
export function ConfigItemCard({
  title,
  summary,
  index,
  count,
  onMove,
  onRemove,
  canRemove,
  disabled = false,
  open,
  onOpenChange,
  children,
}: ConfigItemCardProps) {
  const { t } = useTranslation();
  return (
    <Collapsible
      open={open}
      onOpenChange={onOpenChange}
      className="rounded-lg border border-border bg-card"
    >
      <div className="flex items-center gap-0.5 py-1 pr-1 pl-2">
        <CollapsibleTrigger className="group flex min-w-0 flex-1 items-center gap-2 rounded-md px-1 py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <ChevronRight
            className="size-4 shrink-0 text-soft-foreground transition-transform group-data-[panel-open]:rotate-90"
            aria-hidden="true"
          />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">{title}</span>
            {summary && (
              <span className="block truncate text-xs text-soft-foreground">
                {summary}
              </span>
            )}
          </span>
        </CollapsibleTrigger>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={t("workspace_item_move_up", { name: title })}
          disabled={disabled || index === 0}
          onClick={() => onMove(-1)}
        >
          <ArrowUp />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={t("workspace_item_move_down", { name: title })}
          disabled={disabled || index === count - 1}
          onClick={() => onMove(1)}
        >
          <ArrowDown />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={t("workspace_item_remove", { name: title })}
          disabled={disabled || !canRemove}
          onClick={onRemove}
        >
          <Trash2 />
        </Button>
      </div>
      <CollapsibleContent className="space-y-4 border-t border-soft-border p-3">
        {children}
      </CollapsibleContent>
    </Collapsible>
  );
}

/**
 * Settings that most items keep as they are (units, decimals, extra codes),
 * closed until asked for, so an item shows what is usually changed.
 */
export function ConfigMoreOptions({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <Collapsible>
      <CollapsibleTrigger className="group/more-options flex items-center gap-1 rounded-sm text-xs font-medium text-soft-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
        {t("more_options")}
        <ChevronDown
          className="size-3.5 transition-transform group-data-[panel-open]/more-options:rotate-180"
          aria-hidden="true"
        />
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-3 space-y-4 border-t border-soft-border pt-3">
        {children}
      </CollapsibleContent>
    </Collapsible>
  );
}

/**
 * Which items of a list are open. The items have no id of their own, so the
 * positions are kept and follow each item as it is moved or its neighbours
 * are removed: an open card stays the card that was opened.
 */
export function useOpenItems() {
  const [open, setOpen] = useState<ReadonlySet<number>>(new Set());
  const remap = (position: (index: number) => number | undefined) =>
    setOpen(
      (current) =>
        new Set(
          [...current].flatMap((index) => {
            const next = position(index);
            return next === undefined ? [] : [next];
          }),
        ),
    );
  return {
    isOpen: (index: number) => open.has(index),
    setOpen: (index: number, value: boolean) =>
      setOpen((current) => {
        const next = new Set(current);
        if (value) next.add(index);
        else next.delete(index);
        return next;
      }),
    /** After {@link moveItem}: the two items changed places. */
    moved: (index: number, offset: -1 | 1) =>
      remap((current) =>
        current === index
          ? index + offset
          : current === index + offset
            ? index
            : current,
      ),
    removed: (index: number) =>
      remap((current) =>
        current === index ? undefined : current > index ? current - 1 : current,
      ),
    /** The list was replaced: nothing is open. */
    reset: () => setOpen(new Set()),
  };
}

/** Moves the item at `index` by `offset` places. */
export function moveItem<T>(items: T[], index: number, offset: -1 | 1) {
  const next = [...items];
  const target = index + offset;
  if (target < 0 || target >= next.length) return next;
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}
