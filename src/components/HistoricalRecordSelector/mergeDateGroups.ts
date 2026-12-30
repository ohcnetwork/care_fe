export interface DateGroupedRecords<T> {
  date: string;
  /** ISO `created_date` (`""` for the undated group); sorted on this, not the formatted heading. */
  sortKey: string;
  records: T[];
}

/** Newest first, with the undated group last. */
export function byDateDescending<T>(
  a: DateGroupedRecords<T>,
  b: DateGroupedRecords<T>,
): number {
  if (!a.sortKey) return 1;
  if (!b.sortKey) return -1;
  return b.sortKey.localeCompare(a.sortKey);
}

export function mergeDateGroups<T>(
  existing: DateGroupedRecords<T>[],
  incoming: DateGroupedRecords<T>[],
) {
  const byDate = new Map(existing.map((group) => [group.date, group]));
  for (const group of incoming) {
    const previous = byDate.get(group.date);
    if (!previous) {
      byDate.set(group.date, group);
      continue;
    }

    // Compare only with earlier pages. Equal records within the new page
    // remain separate, and selected records keep their object identity.
    const seen = new Set(
      previous.records.map((record) => JSON.stringify(record)),
    );
    const additions = group.records.filter(
      (record) => !seen.has(JSON.stringify(record)),
    );
    byDate.set(group.date, {
      ...previous,
      records: [...previous.records, ...additions],
    });
  }
  return [...byDate.values()].sort(byDateDescending);
}
