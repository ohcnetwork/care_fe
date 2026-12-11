import { Code } from "@/types/base/code/code";
import { DOSAGE_UNITS_CODES } from "@/types/emr/medicationRequest/medicationRequest";

/** Shared by the desktop grid and the mobile flow of the medication request form. */

/** What a prescriber may type after an amount ("5 ml", "500mg") for each unit. */
const UNIT_ALIASES: Record<string, readonly string[]> = {
  "{tbl}": ["tab", "tabs", "tablet", "tablets", "tbl"],
  g: ["g", "gm", "gms", "gram", "grams"],
  mg: ["mg", "mgs", "milligram", "milligrams"],
  ug: ["mcg", "ug", "µg", "microgram", "micrograms"],
  mL: ["ml", "mls", "milliliter", "milliliters", "millilitre", "millilitres"],
  "[drp]": ["drop", "drops", "gtt", "gtts"],
  "[iU]": ["iu", "unit", "units"],
  "{count}": ["count", "no", "nos"],
};

/** How a unit is written beside an amount where room is short ("mg", "IU");
 *  it keeps its full name in lists and summaries. */
const UNIT_SHORT_LABELS: Record<string, string> = {
  g: "g",
  mg: "mg",
  ug: "mcg",
  mL: "mL",
  "[drp]": "drops",
  "[iU]": "IU",
};

export function shortDoseUnit(unit: Code): string {
  return UNIT_SHORT_LABELS[unit.code] ?? unit.display ?? unit.code;
}

/** An amount, then optionally a unit: "5", "2.5 ml", "500mg", "2 international unit". */
const DOSE_TEXT = /^(\d*\.?\d*)\s*([a-zµ]+(?: [a-zµ]+)*)?$/i;

/**
 * The amount and the unit text in what was typed, or null when it is
 * neither ("abc", "5 5").
 */
export function parseDoseText(
  text: string,
): { value: string; unitText: string } | null {
  const match = text.trim().match(DOSE_TEXT);
  if (!match) return null;
  const [, value, unitText = ""] = match;
  // A unit only follows an amount.
  if (unitText && !value) return null;
  return { value: value === "." ? "0." : value, unitText };
}

/** The unit a typed abbreviation or name stands for, among `units`. */
export function matchDoseUnit(
  unitText: string,
  units: readonly Code[] = DOSAGE_UNITS_CODES,
): Code | undefined {
  const text = unitText.toLowerCase();
  if (!text) return undefined;
  return units.find(
    (unit) =>
      unit.code.toLowerCase() === text ||
      unit.display.toLowerCase() === text ||
      UNIT_ALIASES[unit.code]?.includes(text),
  );
}

/**
 * The units a partly typed unit could be ("m" → milligram, microgram,
 * milliliter), or all of them when none is typed.
 */
export function unitsMatching(
  unitText: string,
  units: readonly Code[] = DOSAGE_UNITS_CODES,
): readonly Code[] {
  const text = unitText.toLowerCase();
  if (!text) return units;
  return units.filter((unit) =>
    [unit.code, unit.display, ...(UNIT_ALIASES[unit.code] ?? [])].some((name) =>
      name.toLowerCase().startsWith(text),
    ),
  );
}

const unitByCode = (code: string) =>
  DOSAGE_UNITS_CODES.find((unit) => unit.code === code);

/**
 * The dose unit a coded medicine's name implies ("Paracetamol 500 mg oral
 * tablet" → tablets, "… oral suspension" → mL, "… eye drops" → drop), or
 * undefined when it doesn't say. Capsules, creams, inhalers and the like
 * have no unit of their own in the list, so they get none.
 */
export function inferDoseUnit(name?: string): Code | undefined {
  if (!name) return undefined;
  const text = name.toLowerCase();
  if (/\bdrops?\b/.test(text)) return unitByCode("[drp]");
  if (/\btablets?\b/.test(text)) return unitByCode("{tbl}");
  if (
    /\b(solution|suspension|syrup|elixir|emulsion|injection|infusion)\b/.test(
      text,
    )
  ) {
    return unitByCode("mL");
  }
  return undefined;
}

/**
 * The units to offer: the field's current unit first when the list lacks it
 * (a product's own base unit), then the rest.
 */
export function doseUnitOptions(
  current?: Code,
  units: readonly Code[] = DOSAGE_UNITS_CODES,
): readonly Code[] {
  if (!current || units.some((unit) => unit.code === current.code)) {
    return units;
  }
  return [current, ...units];
}
