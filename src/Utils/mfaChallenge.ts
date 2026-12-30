import { MfaAuthenticationToken } from "@/types/auth/auth";

const STORAGE_KEY = "care_mfa_challenge";

/** Keeps the pending two-factor step of a sign-in across a page reload. */
export function storeMfaChallenge(challenge: MfaAuthenticationToken) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(challenge));
}

export function readMfaChallenge(): MfaAuthenticationToken | null {
  return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
}

export function clearMfaChallenge() {
  localStorage.removeItem(STORAGE_KEY);
}
