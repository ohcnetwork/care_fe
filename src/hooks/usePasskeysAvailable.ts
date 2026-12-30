import { browserSupportsWebAuthn } from "@simplewebauthn/browser";
import { useQuery } from "@tanstack/react-query";

import query from "@/Utils/request/query";
import passkeyApi from "@/types/auth/passkeyApi";

/**
 * Whether this server offers passkeys and this browser can use them. A backend
 * without passkeys answers 404, which counts as "no". The answer is persisted
 * so that the sign-in form doesn't shift on later visits.
 */
export function usePasskeysAvailable() {
  const { data } = useQuery({
    queryKey: ["passkey-status"],
    queryFn: query(passkeyApi.status, { silent: true }),
    meta: { persist: true },
  });
  return !!data?.enabled && browserSupportsWebAuthn();
}
