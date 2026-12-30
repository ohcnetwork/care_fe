/**
 * The claims of a JWT, or undefined if it can't be read. The signature is not
 * checked: use the claims to choose what to show, never to grant access.
 */
export function readJwtClaims(
  token: string | null | undefined,
): Record<string, unknown> | undefined {
  const payload = token?.split(".")[1];
  if (!payload) return undefined;
  try {
    return JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/")));
  } catch {
    return undefined;
  }
}
