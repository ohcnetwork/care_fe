import {
  generateManSuggestions,
  MAN_FREQUENCY_PRESETS,
  MEDICATION_REQUEST_TIMING_OPTIONS,
} from "@/types/emr/medicationRequest/medicationRequest";

/** An M-A-N pattern: "1-0-1", "1/2-0-1", "1-1-1-1". */
const MAN_PATTERN = /^[\d/.½¼¾]+(-[\d/.½¼¾]+)+$/;

/**
 * A frequency's label as short as the field shows it: its M-A-N pattern when
 * it has one ("1-0-1 (Twice a day)" → "1-0-1", "BID (1-1-0)" → "1-1-0"),
 * else its code ("Q6H (Every 6 hours)" → "Q6H", "SOS (As needed)" → "SOS").
 * Free text ("Before meals (30 min)") is not a preset: it stays whole.
 */
export function shortFrequencyLabel(label: string): string {
  const match = label.match(/^(.+?) \((.+)\)$/);
  if (!match) return label;
  const [, outer, inner] = match;
  const isPreset =
    MAN_PATTERN.test(outer) ||
    outer === "SOS" ||
    Object.hasOwn(MEDICATION_REQUEST_TIMING_OPTIONS, outer);
  if (!isPreset) return label;
  return MAN_PATTERN.test(inner) ? inner : outer;
}

/**
 * The frequency suggestions for what the user typed: M-A-N patterns
 * ("1-0-1"), SOS, STAT and the FHIR timing codes ("Q6H").
 *
 * @param currentValue Always kept in the list, so a selected value has a label.
 */
export function getFrequencyOptions(
  searchQuery: string,
  currentValue?: string,
): { value: string; label: string }[] {
  const query = searchQuery.trim();
  const results: { value: string; label: string }[] = [];
  const seen = new Set<string>();

  const add = (value: string, label: string) => {
    if (seen.has(value)) return;
    seen.add(value);
    results.push({ value, label });
  };

  // 1. Generate M-A-N pattern suggestions
  const manSuggestions = generateManSuggestions(query);
  for (const s of manSuggestions) {
    add(s.value, s.label);
  }

  // 2. Add SOS option
  if (!query || "sos".startsWith(query.toLowerCase())) {
    add("SOS", "SOS (As needed)");
  }

  // 3. Add STAT option
  if (!query || "stat".startsWith(query.toLowerCase())) {
    add("STAT", "STAT (Immediately)");
  }

  // 4. Filter FHIR timing options by code or display text
  if (query) {
    const lowerQuery = query.toLowerCase();
    for (const [key, opt] of Object.entries(
      MEDICATION_REQUEST_TIMING_OPTIONS,
    )) {
      // Skip options that are already represented as M-A-N presets
      const isManPreset = MAN_FREQUENCY_PRESETS.some(
        (p) => p.timingKey === key,
      );
      if (isManPreset) continue;

      if (
        key.toLowerCase().startsWith(lowerQuery) ||
        opt.display.toLowerCase().includes(lowerQuery) ||
        opt.timing.code?.display.toLowerCase().includes(lowerQuery)
      ) {
        add(key, opt.display);
      }
    }
  } else {
    // When empty, show a few common FHIR codes after M-A-N presets
    for (const key of ["QD", "QOD", "Q6H", "Q8H", "Q12H", "BED", "WK"]) {
      const opt = MEDICATION_REQUEST_TIMING_OPTIONS[key];
      if (opt) add(key, opt.display);
    }
  }

  // 5. If query looks like a valid M-A-N but isn't in our generated list,
  //    add it as a "custom" entry so freeform is always allowed.
  const manFullRe = /^[\d]+(?:\/[\d]+)?(-[\d]+(?:\/[\d]+)?){1,3}$/;
  if (query && manFullRe.test(query) && !seen.has(query)) {
    add(query, query);
  }

  // 6. Always include the currently selected value so the button displays
  //    correctly: last, so what was typed ranks first (Enter takes it).
  if (currentValue && !seen.has(currentValue)) {
    const preset = MAN_FREQUENCY_PRESETS.find((p) => p.man === currentValue);
    add(
      currentValue,
      preset ? `${currentValue} (${preset.label})` : currentValue,
    );
  }

  return results;
}
