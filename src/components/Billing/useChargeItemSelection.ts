import { useCallback, useMemo, useState } from "react";

import { ChargeItemRead } from "@/types/billing/chargeItem/chargeItem";

/**
 * Selection is modelled as the set of items the user has explicitly
 * *unchecked*, rather than the set that is checked. Everything else in
 * `chargeItems` is selected. This makes the selection a pure function of the
 * current list:
 *  - freshly fetched / newly added / "load more" items are selected by default,
 *  - items that leave the list (aborted, not billable, ...) drop out of the
 *    selection automatically,
 *  - what's rendered, the total, and what's submitted can never disagree.
 */
export function useChargeItemSelection(chargeItems: ChargeItemRead[]) {
  const [excludedIds, setExcludedIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );

  const selectedItems = useMemo(
    () => chargeItems.filter((item) => !excludedIds.has(item.id)),
    [chargeItems, excludedIds],
  );

  const allSelected =
    chargeItems.length > 0 && selectedItems.length === chargeItems.length;

  const isSelected = (id: string) => !excludedIds.has(id);

  const toggle = useCallback(
    (id: string) =>
      setExcludedIds((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      }),
    [],
  );

  // Only the items in the list change: a search can hide others, and those
  // keep their state.
  const toggleAll = () =>
    setExcludedIds((prev) => {
      const next = new Set(prev);
      for (const { id } of chargeItems) {
        if (allSelected) next.add(id);
        else next.delete(id);
      }
      return next;
    });

  return { selectedItems, allSelected, isSelected, toggle, toggleAll };
}
