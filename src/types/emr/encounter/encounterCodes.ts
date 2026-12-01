// scripts/validate-env.ts checks REACT_ALLOWED_ENCOUNTER_CLASSES and
// REACT_DEFAULT_DISCHARGE_DISPOSITION against these lists in Node (through the
// Vite config), so keep this file free of imports and enums.

/**
 * Do not use this constant directly. Use `careConfig.encounterClasses` instead.
 */
export const ENCOUNTER_CLASS = [
  "imp",
  "amb",
  "obsenc",
  "emer",
  "vr",
  "hh",
] as const;

export const ENCOUNTER_DISCHARGE_DISPOSITION = [
  "home",
  "other_hcf",
  "aadvice",
  "exp",
  "alt_home",
  "hosp",
  "long",
  "psy",
  "rehab",
  "snf",
  "oth",
] as const;
