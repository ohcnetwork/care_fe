import type { TokenData } from "@/types/otp/otp";

/**
 * Reads the persisted patient token and discards values that are not JSON
 * objects. This keeps a corrupted localStorage entry from crashing the app
 * during render.
 */
export function getPatientToken(storageKey: string): TokenData | null {
  const raw = localStorage.getItem(storageKey);
  if (!raw) {
    return null;
  }

  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      parsed !== null &&
      typeof parsed === "object" &&
      !Array.isArray(parsed)
    ) {
      return parsed as TokenData;
    }
  } catch {
    // Fall through to removal below.
  }

  localStorage.removeItem(storageKey);
  return null;
}
