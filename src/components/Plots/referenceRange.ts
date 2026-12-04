import type { Code } from "@/types/base/code/code";
import type { Interpretation } from "@/types/base/qualifiedRange/qualifiedRange";
import type { ObservationReferenceRange } from "@/types/emr/observation/observation";
import type { PlotRange } from "@/types/emr/observation/plotConfig";

export type RangeSeverity = "normal" | "abnormal" | "critical";
export type RangeDirection = "high" | "low";

/** A reference range band, ready to draw. */
export interface ReferenceBand {
  min?: number;
  max?: number;
  severity: RangeSeverity;
  /** Set for abnormal and critical bands above or below the normal band. */
  direction?: RangeDirection;
  interpretation: Interpretation;
}

/** How a reading compares with its reference range. */
export interface ReadingFlag {
  severity: RangeSeverity;
  direction?: RangeDirection;
  /** Absent when the reading is outside every band. */
  interpretation?: Interpretation;
}

export interface ReadingReference {
  bands: ReferenceBand[];
  /** Where the bands came from; absent when there are none. */
  source?: "observation" | "config";
  /** Configured ranges were skipped because the reading is in another unit. */
  unitMismatch?: boolean;
}

// FHIR ObservationInterpretation codes (v3).
const CRITICAL_CODES = new Set(["HH", "LL", "AA"]);
const ABNORMAL_CODES = new Set(["H", "L", "A", "HU", "LU"]);

/** Reads the severity and direction from an interpretation's code, else from its highlight. */
export function interpretationSeverity(interpretation?: Interpretation): {
  severity: RangeSeverity;
  direction?: RangeDirection;
} {
  const code = interpretation?.code?.code?.trim().toUpperCase() ?? "";
  const direction = code.startsWith("H")
    ? "high"
    : code.startsWith("L")
      ? "low"
      : undefined;
  if (CRITICAL_CODES.has(code)) return { severity: "critical", direction };
  if (ABNORMAL_CODES.has(code)) return { severity: "abnormal", direction };
  if (code === "N") return { severity: "normal" };
  return { severity: interpretation?.highlight ? "abnormal" : "normal" };
}

const toBound = (value?: number | string | null) => {
  if (value === undefined || value === null || value === "") return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
};

/** Turns configured or recorded ranges into bands, in their original order. */
export function toBands(
  ranges: (PlotRange | ObservationReferenceRange)[],
): ReferenceBand[] {
  const bands = ranges.flatMap((range): ReferenceBand[] => {
    const min = toBound(range.min);
    const max = toBound(range.max);
    if (min === undefined && max === undefined) return [];
    const interpretation = range.interpretation ?? { display: "" };
    return [
      { min, max, ...interpretationSeverity(interpretation), interpretation },
    ];
  });
  // Without a direction in the code, place a band by where it lies against the normal band.
  const normal = bands.find((band) => band.severity === "normal");
  return bands.map((band) => {
    if (band.severity === "normal" || band.direction || !normal) return band;
    if (
      normal.max !== undefined &&
      band.min !== undefined &&
      band.min >= normal.max
    )
      return { ...band, direction: "high" };
    if (
      normal.min !== undefined &&
      band.max !== undefined &&
      band.max <= normal.min
    )
      return { ...band, direction: "low" };
    return band;
  });
}

const holds = (band: ReferenceBand, value: number) =>
  (band.min === undefined || value >= band.min) &&
  (band.max === undefined || value <= band.max);

const distance = (band: ReferenceBand, value: number) =>
  band.min !== undefined && value < band.min
    ? band.min - value
    : band.max !== undefined && value > band.max
      ? value - band.max
      : 0;

/** Compares a value with the bands. The first band that holds it wins. */
export function classifyValue(
  value: number,
  bands: ReferenceBand[],
): ReadingFlag | undefined {
  if (!bands.length) return undefined;
  const match = bands.find((band) => holds(band, value));
  if (match) {
    return {
      severity: match.severity,
      direction: match.direction,
      interpretation: match.interpretation,
    };
  }
  // A value in a gap between bands takes the nearest band. A value beyond the
  // normal band with nothing configured past it is still out of range.
  const nearest = bands.reduce((best, band) =>
    distance(band, value) < distance(best, value) ? band : best,
  );
  if (nearest.severity !== "normal") {
    return {
      severity: nearest.severity,
      direction: nearest.direction,
      interpretation: nearest.interpretation,
    };
  }
  return {
    severity: "abnormal",
    direction:
      nearest.max !== undefined && value > nearest.max ? "high" : "low",
  };
}

const sameText = (a?: string, b?: string) =>
  !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Readings without a unit are taken to be in the configured unit. When both
 * units have a code, the codes decide, case and all: in UCUM "mL" is millilitres
 * and "ML" megalitres. Displays are compared only when a code is missing.
 */
export function unitsMatch(readingUnit?: Code, configuredUnit?: Code) {
  if (!readingUnit?.code && !readingUnit?.display) return true;
  if (!configuredUnit?.code && !configuredUnit?.display) return true;
  const readingCode = readingUnit.code?.trim();
  const configuredCode = configuredUnit.code?.trim();
  if (readingCode && configuredCode) return readingCode === configuredCode;
  return sameText(readingUnit.display, configuredUnit.display);
}

/**
 * Picks the ranges for one reading: those recorded on the observation (from
 * its observation definition, which can depend on the patient) first, then
 * the configured defaults when the reading is in the configured unit.
 */
export function resolveReadingReference({
  recordedRanges,
  configuredRanges,
  readingUnit,
  configuredUnit,
}: {
  recordedRanges?: ObservationReferenceRange[];
  configuredRanges: PlotRange[];
  readingUnit?: Code;
  configuredUnit?: Code;
}): ReadingReference {
  const recorded = toBands(recordedRanges ?? []);
  if (recorded.length) return { bands: recorded, source: "observation" };
  if (!configuredRanges.length) return { bands: [] };
  if (!unitsMatch(readingUnit, configuredUnit)) {
    return { bands: [], unitMismatch: true };
  }
  return { bands: toBands(configuredRanges), source: "config" };
}

/** The translation key of a flag's label, for flags without an interpretation of their own. */
export function flagLabelKey(flag: ReadingFlag) {
  if (flag.severity === "critical") {
    if (flag.direction === "high") return "plot_flag_critical_high";
    if (flag.direction === "low") return "plot_flag_critical_low";
    return "plot_flag_critical";
  }
  if (flag.severity === "normal") return "plot_legend_normal";
  if (flag.direction === "high") return "plot_flag_high";
  if (flag.direction === "low") return "plot_flag_low";
  return "plot_flag_abnormal";
}

/** The normal band, for a label such as "Normal 51–90". */
export function normalBand(bands: ReferenceBand[]) {
  return bands.find((band) => band.severity === "normal");
}
