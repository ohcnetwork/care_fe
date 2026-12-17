import { TokenData } from "@/types/otp/otp";

// A token that cannot be read counts as expired.
export function isPatientTokenActive(tokenData: TokenData | null | undefined) {
  const payload = tokenData?.token?.split(".")[1];
  if (!payload) return false;
  try {
    const { exp } = JSON.parse(
      atob(payload.replace(/-/g, "+").replace(/_/g, "/")),
    ) as { exp?: number };
    return typeof exp === "number" && exp * 1000 > Date.now();
  } catch {
    return false;
  }
}

/**
 * Patient pages show their own errors, but an expired sign-in (401 or 403)
 * still goes to the global handler, which opens the session expired page.
 */
export const silentUnlessSignedOut = (res: Response) =>
  res.status !== 401 && res.status !== 403;
