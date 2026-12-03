import { ArrowDown, ArrowUp, ChevronRight, Trash2 } from "lucide-react";
import type { ReactNode } from "react";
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
  defaultOpen?: boolean;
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
  defaultOpen = false,
  children,
}: ConfigItemCardProps) {
  const { t } = useTranslation();
  return (
    <Collapsible
      defaultOpen={defaultOpen}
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

/** Moves the item at `index` by `offset` places. */
export function moveItem<T>(items: T[], index: number, offset: -1 | 1) {
  const next = [...items];
  const target = index + offset;
  if (target < 0 || target >= next.length) return next;
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}
