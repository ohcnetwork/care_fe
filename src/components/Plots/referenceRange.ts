import type { Code } from "@/types/base/code/code";
import type { Condition } from "@/types/base/condition/condition";
import type { Interpretation } from "@/types/base/qualifiedRange/qualifiedRange";
import type { EncounterRead } from "@/types/emr/encounter/encounter";
import type {
  ObservationBase,
  ObservationReferenceRange,
} from "@/types/emr/observation/observation";
import type {
  PlotQualifiedRange,
  PlotRange,
} from "@/types/emr/observation/plotConfig";
import type { PatientRead } from "@/types/emr/patient/patient";
import type { TagConfig } from "@/types/emr/tagConfig/tagConfig";
import dayjs from "@/Utils/dayjs";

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
  /** The title of the configured set of ranges that applied. */
  title?: string;
  /** Configured ranges were skipped because the reading is in another unit. */
  unitMismatch?: boolean;
  /** No configured set of ranges is for this patient. */
  notForPatient?: boolean;
}

/** Who the readings are of, for the conditions of configured ranges. */
export interface RangeSubject {
  patient?: Pick<
    PatientRead,
    | "date_of_birth"
    | "year_of_birth"
    | "gender"
    | "instance_tags"
    | "facility_tags"
  >;
  /** The encounter being viewed. Its conditions hold only for its readings. */
  encounter?: Pick<EncounterRead, "id" | "encounter_class" | "tags">;
}

/**
 * The patient's age at a time in whole years, months or days, counted as the
 * server counts it for observation definitions: from the date of birth, else
 * from 1 January of the year of birth. Undefined when neither is known.
 */
function ageAt(
  patient: RangeSubject["patient"],
  time: number,
  unit: string = "years",
) {
  const born = patient?.date_of_birth
    ? dayjs(patient.date_of_birth)
    : patient?.year_of_birth
      ? dayjs(new Date(patient.year_of_birth, 0, 1))
      : undefined;
  if (!born?.isValid()) return undefined;
  const at = dayjs(time);
  const years = at.diff(born, "year");
  const months = at.diff(born, "month");
  if (unit === "months") return months;
  if (unit === "days") {
    const days = at.diff(born.add(months, "month"), "day");
    return years * 365 + (months - years * 12) * 30 + days;
  }
  return years;
}

/** Whether one of the tags, by id, was on at a time: tags that expire hold until then. */
const hasTag = (tags: TagConfig[] | undefined, ids: string, time: number) => {
  const wanted = new Set(ids.split(",").map((id) => id.trim()));
  return (tags ?? []).some(
    (tag) =>
      wanted.has(tag.id) && (!tag.expiry || time <= Date.parse(tag.expiry)),
  );
};

function conditionHolds(
  condition: Condition,
  subject: RangeSubject,
  time: number,
  readingEncounter?: string | null,
) {
  const { patient, encounter } = subject;
  // Encounter conditions are known only for the readings of the encounter
  // being viewed.
  const ownEncounter = !!encounter && readingEncounter === encounter.id;
  const operation: string = condition.operation;
  const value = condition.value as Record<string, unknown> | string;
  const field = (key: string) =>
    typeof value === "object" ? value[key] : undefined;
  switch (condition.metric) {
    case "patient_age": {
      const age = ageAt(patient, time, field("value_type") as string);
      if (age === undefined) return false;
      if (operation === "equality") return age === Number(field("value"));
      return age >= Number(field("min")) && age <= Number(field("max"));
    }
    case "patient_gender":
      return !!patient && patient.gender === value;
    case "encounter_class":
      return ownEncounter && encounter.encounter_class === value;
    case "patient_tag":
    case "encounter_tag": {
      const ids = String(field("value") ?? "");
      const ofPatient =
        condition.metric === "patient_tag" || field("value_type") === "patient";
      if (ofPatient) {
        return hasTag(
          [
            ...(patient?.instance_tags ?? []),
            ...(patient?.facility_tags ?? []),
          ],
          ids,
          time,
        );
      }
      return ownEncounter && hasTag(encounter.tags, ids, time);
    }
    default:
      return false;
  }
}

/**
 * The first set of ranges whose conditions all hold for a reading, as the
 * server picks the qualified range of an observation definition.
 */
export function matchQualifiedRange(
  sets: PlotQualifiedRange[],
  subject: RangeSubject,
  time: number,
  readingEncounter?: string | null,
) {
  return sets.find((set) =>
    set.conditions.every((condition) =>
      conditionHolds(condition, subject, time, readingEncounter),
    ),
  );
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

/** A panel shows one flag. On ties, keep the observation first, then component order. */
export function mostSevereHighlight(
  observation: Pick<ObservationBase, "interpretation" | "component">,
): Interpretation | undefined {
  const interpretations = [
    observation.interpretation,
    ...(observation.component?.map((component) => component.interpretation) ??
      []),
  ];
  let abnormal: Interpretation | undefined;
  let normal: Interpretation | undefined;
  for (const item of interpretations) {
    if (!item?.highlight) continue;
    const { severity } = interpretationSeverity(item);
    if (severity === "critical") return item;
    if (severity === "abnormal") abnormal ??= item;
    else normal ??= item;
  }
  return abnormal ?? normal;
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

const isBelow = (band: ReferenceBand, value: number) =>
  band.max !== undefined && band.max < value;

/** The band closest to a value; of two as close, the first. */
const nearestBand = (bands: ReferenceBand[], value: number) =>
  bands.reduce<ReferenceBand | undefined>(
    (best, band) =>
      !best || distance(band, value) < distance(best, value) ? band : best,
    undefined,
  );

/**
 * Compares a value with the bands. The first band that holds it wins.
 * Undefined when the bands do not say what the value means.
 */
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
  const nearest = nearestBand(bands, value)!;
  // The side of the nearest band that the value lies on.
  const side: RangeDirection = isBelow(nearest, value) ? "high" : "low";
  // A value beyond the normal band, with or without a band past it, is out of
  // range.
  if (nearest.severity === "normal") {
    return { severity: "abnormal", direction: side };
  }
  // The closest band on the other side of the value, when it lies in a gap.
  const across = nearestBand(
    bands.filter((band) => isBelow(band, value) !== isBelow(nearest, value)),
    value,
  );
  // An out-of-range band also speaks for a value just outside it when the
  // value is further out than the band (above the last high band), or in a
  // gap next to the normal band or between two bands of one direction. Any
  // other value is one the bands say nothing about: bands that list only
  // what is low or high leave what lies between or before them unflagged.
  const applies = across
    ? across.severity === "normal" ||
      (!!nearest.direction && across.direction === nearest.direction)
    : nearest.direction === side;
  if (!applies) return undefined;
  return {
    severity: nearest.severity,
    direction: nearest.direction,
    interpretation: nearest.interpretation,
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
 * the configured set for the patient at the reading, when the reading is in
 * the configured unit.
 */
export function resolveReadingReference({
  recordedRanges,
  qualifiedRanges,
  readingUnit,
  configuredUnit,
  subject,
  time,
  readingEncounter,
}: {
  recordedRanges?: ObservationReferenceRange[];
  qualifiedRanges: PlotQualifiedRange[];
  readingUnit?: Code;
  configuredUnit?: Code;
  subject: RangeSubject;
  time: number;
  readingEncounter?: string | null;
}): ReadingReference {
  const recorded = toBands(recordedRanges ?? []);
  if (recorded.length) return { bands: recorded, source: "observation" };
  if (!qualifiedRanges.length) return { bands: [] };
  const set = matchQualifiedRange(
    qualifiedRanges,
    subject,
    time,
    readingEncounter,
  );
  const bands = toBands(set?.ranges ?? []);
  if (!bands.length)
    return { bands: [], title: set?.title, notForPatient: true };
  if (!unitsMatch(readingUnit, configuredUnit)) {
    return { bands: [], unitMismatch: true };
  }
  return { bands, source: "config", title: set?.title };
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

/**
 * A band's bounds as readings meet them. Bands share bounds and the first
 * that holds a value wins, so a bound that an earlier band holds is not the
 * band's own: in NEWS2, a pulse of 50 is low, and "normal" starts above it.
 */
export function effectiveBounds(band: ReferenceBand, bands: ReferenceBand[]) {
  const owner = (value: number) => bands.find((other) => holds(other, value));
  return {
    min: band.min,
    max: band.max,
    minExclusive: band.min !== undefined && owner(band.min) !== band,
    maxExclusive: band.max !== undefined && owner(band.max) !== band,
  };
}

/**
 * Where a chart draws its limit lines: the edges of the normal band, and of
 * the critical bands, which win where both meet. Bounds only between two
 * abnormal bands are left out. Each line's label is the first value flagged
 * beyond it, one step of the precision past a bound that the band inside
 * holds: NEWS2's systolic line at 219 reads 220, where critical starts.
 */
export function limitLines(bands: ReferenceBand[], precision?: number) {
  const step = precision === undefined ? 0 : 10 ** -precision;
  const normal = normalBand(bands);
  const lines = new Map<number, boolean>();
  for (const band of bands) {
    if (band.severity === "abnormal") continue;
    for (const value of [band.min, band.max]) {
      if (value === undefined) continue;
      lines.set(value, lines.get(value) || band.severity === "critical");
    }
  }
  return [...lines].map(([value, critical]) => {
    const above = normal?.max !== undefined && value >= normal.max;
    const beyond = bands.find(
      (band) =>
        band !== normal && (above ? band.min === value : band.max === value),
    );
    const edge = beyond && effectiveBounds(beyond, bands);
    const label = !edge
      ? value
      : above
        ? edge.minExclusive
          ? value + step
          : value
        : edge.maxExclusive
          ? value - step
          : value;
    return { value, critical, label };
  });
}
