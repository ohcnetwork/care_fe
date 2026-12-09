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
