import type { Code } from "@/types/base/code/code";
import type {
  ObservationPlotConfig,
  PlotGroup,
  PlotQualifiedRange,
} from "@/types/emr/observation/plotConfig";

/** A vitals matrix row; alias codes for the same vital share it. */
export interface VitalRowSpec {
  code: Code;
  codes: Code[];
  /** The row's name; else the first code's display. */
  label?: string;
  /** The unit of the ranges, and of readings that have no unit. */
  unit?: Code;
  precision?: number;
  /** Flag readings that have no recorded ranges of their own. */
  qualifiedRanges?: PlotQualifiedRange[];
}

const LOINC = "http://loinc.org";
const UCUM = "http://unitsofmeasure.org";

// Displays follow the units of public/config/plots.json, so a directly
// entered reading reads the same as the charts.
export const CELSIUS: Code = { system: UCUM, code: "Cel", display: "°C" };
export const FAHRENHEIT: Code = { system: UCUM, code: "[degF]", display: "°F" };

const MM_HG: Code = { system: UCUM, code: "mm[Hg]", display: "mmHg" };
const BEATS_PER_MINUTE: Code = { system: UCUM, code: "/min", display: "bpm" };
const BREATHS_PER_MINUTE: Code = {
  system: UCUM,
  code: "/min",
  display: "breaths/min",
};
const PERCENT: Code = { system: UCUM, code: "%", display: "%" };

/** The UCUM unit a directly entered standard vital is recorded in. */
const STANDARD_VITAL_UNITS: Record<string, Code> = {
  "8480-6": MM_HG,
  "8462-4": MM_HG,
  "8867-4": BEATS_PER_MINUTE,
  "8310-5": CELSIUS,
  "9279-1": BREATHS_PER_MINUTE,
  "2708-6": PERCENT,
  "59408-5": PERCENT,
  "20564-1": PERCENT,
};

export function standardVitalUnit(code: Pick<Code, "system" | "code">) {
  return code.system === LOINC ? STANDARD_VITAL_UNITS[code.code] : undefined;
}

export function isBodyTemperature(code: Pick<Code, "system" | "code">) {
  return code.system === LOINC && code.code === "8310-5";
}

/** Which half of a blood pressure reading a code records, if any. */
export function bloodPressurePart(code: Pick<Code, "system" | "code">) {
  if (code.system !== LOINC) return undefined;
  if (code.code === "8480-6") return "systolic";
  if (code.code === "8462-4") return "diastolic";
  return undefined;
}

/**
 * The standard vital signs, in display order. Primary parameters also chart
 * measurements that are not vitals (glucose, height, weight, girth, FiO2), so
 * the default matrix lists only these. SpO2 is recorded under several LOINC
 * codes, which are merged into one row.
 */
export const STANDARD_VITAL_LOINC_CODES: readonly (readonly string[])[] = [
  ["8480-6"], // Systolic blood pressure
  ["8462-4"], // Diastolic blood pressure
  ["8867-4"], // Heart rate
  ["8310-5"], // Body temperature
  ["9279-1"], // Respiratory rate
  ["2708-6", "59408-5", "20564-1"], // Oxygen saturation
];

export function vitalCodeKey(code: Pick<Code, "system" | "code">) {
  return `${code.system}|${code.code}`;
}

export function vitalRowsFromCodes(codes: Code[]): VitalRowSpec[] {
  return codes.map((code) => ({ code, codes: [code] }));
}

/**
 * Builds the default rows from the deployment's primary parameters, so row
 * names follow its configuration. Vitals it does not chart are left out.
 */
export function standardVitalRows(plots: ObservationPlotConfig) {
  // Each code with the chart and series that plot it, for their unit and ranges.
  const configured = new Map<
    string,
    { code: Code; group: PlotGroup; qualifiedRanges: PlotQualifiedRange[] }
  >();
  for (const group of plots.find((plot) => plot.id === "primary-parameters")
    ?.groups ?? []) {
    for (const series of group.series) {
      for (const code of series.codes) {
        const key = vitalCodeKey(code);
        if (code.display && !configured.has(key))
          configured.set(key, {
            code,
            group,
            qualifiedRanges: series.qualifiedRanges,
          });
      }
    }
  }
  return STANDARD_VITAL_LOINC_CODES.flatMap((aliases): VitalRowSpec[] => {
    const matches = aliases.flatMap((code) => {
      const match = configured.get(vitalCodeKey({ system: LOINC, code }));
      return match ? [match] : [];
    });
    if (!matches.length) return [];
    const [{ code, group, qualifiedRanges }] = matches;
    return [
      {
        code,
        codes: matches.map((match) => match.code),
        unit: group.unit,
        precision: group.precision,
        qualifiedRanges,
      },
    ];
  });
}
