import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
  WebAuthnAbortService,
} from "@simplewebauthn/browser";
import { t } from "i18next";

import { otpErrorMessages } from "@/components/Auth/otpErrorMessages";

import mutate from "@/Utils/request/mutate";
import { HTTPError } from "@/Utils/request/types";
import {
  PasskeyAssertion,
  PasskeyCreationOptions,
  PasskeyRequestOptions,
} from "@/types/auth/passkey";
import passkeyApi from "@/types/auth/passkeyApi";

/**
 * Opens the browser's passkey prompt. When `signal` aborts, the prompt closes
 * and its answer is dropped. The screen that opened the prompt shows its
 * errors (see `passkeyErrorMessage`), so the global error handler must not
 * toast them.
 */
async function openPrompt<T>(
  prompt: () => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  const closePrompt = () => WebAuthnAbortService.cancelCeremony();
  signal?.addEventListener("abort", closePrompt);
  try {
    signal?.throwIfAborted();
    if (!browserSupportsWebAuthn()) {
      throw new DOMException("No WebAuthn support", "NotSupportedError");
    }
    const answer = await prompt();
    signal?.throwIfAborted();
    return answer;
  } catch (error) {
    throw Object.assign(error as Error, { silent: true });
  } finally {
    signal?.removeEventListener("abort", closePrompt);
  }
}

/** Asks the user for one of their passkeys. Call it from a click handler. */
export async function getPasskeyAssertion(
  { challenge_id, options }: PasskeyRequestOptions,
  signal?: AbortSignal,
): Promise<PasskeyAssertion> {
  const credential = await openPrompt(
    () => startAuthentication({ optionsJSON: options }),
    signal,
  );
  return { challenge_id, credential };
}

/** Asks the device to create a passkey. Call it from a click handler. */
export async function createPasskey(
  { challenge_id, options }: PasskeyCreationOptions,
  signal?: AbortSignal,
) {
  const credential = await openPrompt(
    () => startRegistration({ optionsJSON: options }),
    signal,
  );
  return { challenge_id, credential };
}

/** Proves that the signed-in user is present, with one of their passkeys. */
export async function reauthenticateWithPasskey(
  signal?: AbortSignal,
): Promise<PasskeyAssertion> {
  return getPasskeyAssertion(
    await mutate(passkeyApi.reauthenticateOptions, { silent: true })(),
    signal,
  );
}

/** What went wrong in a passkey prompt or request, in words for the user. */
export function passkeyErrorMessage(error: unknown): string {
  if (error instanceof HTTPError) {
    if (error.status === 429) return t("passkey_error_too_many_attempts");
    if (error.cause?.code === "authentication_failed") {
      return t("incorrect_password");
    }
    return (
      Object.values(otpErrorMessages(error))[0] ?? t("something_went_wrong")
    );
  }

  switch (error instanceof Error && error.name) {
    // Browsers report a cancelled prompt, a timeout and "no passkey here" alike.
    case "NotAllowedError":
    case "AbortError":
      return t("passkey_error_cancelled");
    case "InvalidStateError":
      return t("passkey_error_already_registered");
    case "SecurityError":
      return t("passkey_error_wrong_address");
    case "ConstraintError":
    case "NotSupportedError":
      return t("passkey_error_unsupported_device");
    default:
      return t("something_went_wrong");
  }
}
