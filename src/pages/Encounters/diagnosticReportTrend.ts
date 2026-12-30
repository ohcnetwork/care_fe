import { Code } from "@/types/base/code/code";
import {
  Interpretation,
  QualifiedRange,
} from "@/types/base/qualifiedRange/qualifiedRange";
import {
  ObservationRead,
  ObservationReferenceRange,
  ObservationStatus,
  QuestionnaireSubmitResultValue,
} from "@/types/emr/observation/observation";

export interface TrendCell {
  value: QuestionnaireSubmitResultValue;
  interpretation?: Interpretation;
  referenceRange?: ObservationReferenceRange[];
  qualifiedRanges?: QualifiedRange[];
}

export interface TrendRow {
  key: string;
  title?: string;
  /** By report id. */
  cells: Map<string, TrendCell>;
}

/** An observation across reports: its own values, its components', or both. */
export interface TrendGroup extends TrendRow {
  code?: Code | null;
  components: TrendRow[];
}

export function valueOf(value?: QuestionnaireSubmitResultValue) {
  const text = value?.value ?? value?.coding?.display;
  return text === null || text === undefined || text === "" ? undefined : text;
}

export function unitOf(value?: QuestionnaireSubmitResultValue) {
  return value?.unit?.code || value?.unit?.display || undefined;
}

/**
 * The unit of all the row's values. Undefined when they are not all in the
 * same one: each value must then show its own.
 */
export function sharedUnit({ cells }: TrendRow) {
  const units = new Set(
    [...cells.values()]
      .filter(({ value }) => valueOf(value) !== undefined)
      .map(({ value }) => unitOf(value)),
  );
  return units.size === 1 ? [...units][0] : undefined;
}

/**
 * A cell with the ranges of all the row's values. Undefined when they differ,
 * in range or in unit: each value must then show its own.
 */
export function sharedRange(row: TrendRow) {
  const cells = [...row.cells.values()].filter(
    ({ value }) => valueOf(value) !== undefined,
  );
  const ranges = new Set(
    cells.map(({ value, referenceRange, qualifiedRanges }) =>
      JSON.stringify([
        unitOf(value),
        referenceRange?.length ? referenceRange : (qualifiedRanges ?? []),
      ]),
    ),
  );
  return ranges.size === 1 ? cells[0] : undefined;
}

/** `key`, or `key#2` for its second use in the same report, and so on. */
function numberRepeats() {
  const seen = new Map<string, number>();
  return (key: string) => {
    const count = (seen.get(key) ?? 0) + 1;
    seen.set(key, count);
    return count === 1 ? key : `${key}#${count}`;
  };
}

function findOrAdd<T extends { key: string }>(rows: T[], row: T) {
  const existing = rows.find(({ key }) => key === row.key);
  if (existing) return existing;
  rows.push(row);
  return row;
}

/**
 * Lines up the results of several reports, newest first. Rows keep the order
 * of the newest report; those that only an earlier one has come after.
 *
 * Results share a row only if both their code and their name match, and a
 * result that a report has twice gets a row for each, so that no value is
 * dropped or shown under another's name.
 */
export function buildTrend(
  reports: { id: string; observations: ObservationRead[] }[],
) {
  const groups: TrendGroup[] = [];

  for (const { id, observations } of reports) {
    const observationKey = numberRepeats();
    for (const observation of observations) {
      if (observation.status === ObservationStatus.ENTERED_IN_ERROR) continue;
      const definition = observation.observation_definition;
      const code = observation.main_code;
      const title =
        definition?.title || definition?.code?.display || code?.display;
      const group = findOrAdd(groups, {
        key: observationKey(
          [code?.system, code?.code ?? definition?.id, title].join("|"),
        ),
        title,
        code,
        cells: new Map(),
        components: [],
      });

      if (!observation.component?.length) {
        group.cells.set(id, {
          value: observation.value,
          interpretation: observation.interpretation,
          referenceRange: observation.reference_range,
          qualifiedRanges: definition?.qualified_ranges,
        });
        continue;
      }

      const componentKey = numberRepeats();
      for (const component of observation.component) {
        findOrAdd(group.components, {
          key: componentKey(
            [
              component.code?.system,
              component.code?.code,
              component.code?.display,
            ].join("|"),
          ),
          title: component.code?.display,
          cells: new Map(),
        }).cells.set(id, {
          value: component.value,
          interpretation: component.interpretation,
          referenceRange: component.reference_range,
          qualifiedRanges: definition?.component?.find(
            (c) => c.code?.code === component.code?.code,
          )?.qualified_ranges,
        });
      }
    }
  }

  return groups;
}
