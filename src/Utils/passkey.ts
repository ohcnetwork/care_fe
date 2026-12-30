import {
  startAuthentication,
  startRegistration,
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
 * The screen that opened the browser's passkey prompt shows its errors (see
 * `passkeyErrorMessage`), so the global error handler must not toast them.
 */
function silencePromptErrors(error: Error): never {
  throw Object.assign(error, { silent: true });
}

/** Asks the user for one of their passkeys. Call it from a click handler. */
export async function getPasskeyAssertion({
  challenge_id,
  options,
}: PasskeyRequestOptions): Promise<PasskeyAssertion> {
  const credential = await startAuthentication({ optionsJSON: options }).catch(
    silencePromptErrors,
  );
  return { challenge_id, credential };
}

/** Asks the device to create a passkey. Call it from a click handler. */
export async function createPasskey({
  challenge_id,
  options,
}: PasskeyCreationOptions) {
  const credential = await startRegistration({ optionsJSON: options }).catch(
    silencePromptErrors,
  );
  return { challenge_id, credential };
}

/** Proves that the signed-in user is present, with one of their passkeys. */
export async function reauthenticateWithPasskey(): Promise<PasskeyAssertion> {
  return getPasskeyAssertion(
    await mutate(passkeyApi.reauthenticateOptions, { silent: true })(),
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
