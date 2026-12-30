import { browserSupportsWebAuthn } from "@simplewebauthn/browser";
import { useQuery } from "@tanstack/react-query";

import query from "@/Utils/request/query";
import { HTTPError } from "@/Utils/request/types";
import passkeyApi from "@/types/auth/passkeyApi";

/**
 * Whether this server offers passkeys and this browser can use them. The
 * answer is persisted so that the sign-in form doesn't shift on later visits.
 */
export function usePasskeysAvailable() {
  const { data } = useQuery({
    queryKey: ["passkey-status"],
    queryFn: async ({ signal }) => {
      try {
        return await query(passkeyApi.status, { silent: true })({ signal });
      } catch (error) {
        // A backend without passkeys. This must replace a persisted "yes".
        if (error instanceof HTTPError && error.status === 404) {
          return { enabled: false };
        }
        throw error;
      }
    },
    meta: { persist: true },
  });
  return !!data?.enabled && browserSupportsWebAuthn();
}
