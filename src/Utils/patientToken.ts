import { readJwtClaims } from "@/Utils/jwt";
import { TokenData } from "@/types/otp/otp";

// A token that cannot be read counts as expired.
export function isPatientTokenActive(tokenData: TokenData | null | undefined) {
  const exp = readJwtClaims(tokenData?.token)?.exp;
  return typeof exp === "number" && exp * 1000 > Date.now();
}

/**
 * For pages that show their own errors, such as the patient pages. An expired
 * sign-in (401 or 403) still goes to the global handler, which opens the
 * session expired page.
 */
export const silentUnlessSignedOut = (res: Response) =>
  res.status !== 401 && res.status !== 403;
