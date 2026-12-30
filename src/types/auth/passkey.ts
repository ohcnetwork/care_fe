import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from "@simplewebauthn/browser";

export interface PasskeyRead {
  id: string;
  name: string;
}

export interface PasskeyStatusResponse {
  enabled: boolean;
}

/** A single-use challenge, valid for 5 minutes. */
export interface PasskeyRequestOptions {
  challenge_id: string;
  options: PublicKeyCredentialRequestOptionsJSON;
}

export interface PasskeyCreationOptions {
  challenge_id: string;
  options: PublicKeyCredentialCreationOptionsJSON;
}

/** The signed answer of an existing passkey to a `PasskeyRequestOptions`. */
export interface PasskeyAssertion {
  challenge_id: string;
  credential: AuthenticationResponseJSON;
}

/**
 * Proof that the signed-in user is present. A user with a passkey gives an
 * assertion, or the password with an authenticator app code. The password
 * alone is enough only while the user has neither.
 */
export type PasskeyReauthRequest =
  PasskeyAssertion | { password: string; code?: string };

export interface PasskeyRegisterRequest {
  challenge_id: string;
  credential: RegistrationResponseJSON;
  name: string;
  /** Leave out to keep the user's current setting. */
  allow_passwordless?: boolean;
}

export interface PasskeyRenameRequest {
  name: string;
}

export interface PasskeySettingsRequest {
  allow_passwordless: boolean;
  reauth: PasskeyReauthRequest;
}
