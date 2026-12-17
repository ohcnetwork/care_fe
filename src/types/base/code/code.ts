import { z } from "zod";

export interface Designation {
  language?: string;
  use?: {
    system: string;
    code: string;
  };
  value?: string;
}

export interface CodeConceptMinimal {
  code: string;
  display: string;
  system: string;
  designation: Designation[];
}

export interface Code {
  system: string;
  code: string;
  display: string;
}

export const CodeSchema = z.object({
  system: z.string(),
  code: z.string(),
  display: z.string(),
});

export type ValueSetSystem =
  | "system-allergy-code"
  | "system-condition-code"
  | "system-symptom-code"
  | "system-medication"
  | "system-additional-instruction"
  | "system-administration-method"
  | "system-as-needed-reason"
  | "system-body-site"
  | "system-route"
  | "system-observation"
  | "system-body-site-observation"
  | "system-collection-method"
  | "system-ucum-units";

/**
 * A term the clinician could not find in the valueset is saved under this
 * code, with what they typed as the display. The backend accepts it in place
 * of any valueset-bound code.
 */
export const OTHER_CODE_SYSTEM = "http://ohc.network/codes";
export const OTHER_CODE = "other";

/** Collapses the whitespace of free text, so the saved display is clean. */
export function normalizeOtherCodeDisplay(text: string): string {
  return text.trim().replace(/\s+/g, " ");
}

export function buildOtherCode(text: string): Code {
  return {
    system: OTHER_CODE_SYSTEM,
    code: OTHER_CODE,
    display: normalizeOtherCodeDisplay(text),
  };
}

export function isOtherCode(
  code: Pick<Code, "system" | "code"> | null | undefined,
): boolean {
  return code?.system === OTHER_CODE_SYSTEM && code?.code === OTHER_CODE;
}

/** The parts of a code that identify a symptom or diagnosis. */
export type ClinicalCode = Pick<Code, "system" | "code" | "display">;

/**
 * What tells one clinical entry from another. Entries typed in by the
 * clinician all share the "other" code, so they are told apart by their text.
 */
export function clinicalCodeKey(code: ClinicalCode): string {
  if (!isOtherCode(code)) return code.code;
  const text = normalizeOtherCodeDisplay(code.display ?? "").toLowerCase();
  return `${OTHER_CODE_SYSTEM}|${text}`;
}

/**
 * Helper function to check if a Code object is valid and has all required properties
 * @param code - The Code object to validate (can be null or undefined)
 * @returns true if code exists and has both system and code properties, false otherwise
 */
export function isCodePresent(code: Code | null | undefined): code is Code {
  return !!(code && code.system && code.code);
}
