import { PasskeyAssertion } from "@/types/auth/passkey";

export enum RequestStatus {
  NOT_FOUND = "not_found",
  EXPIRED = "expired",
  OK = "ok",
}

export interface JwtTokenObtainPair {
  access: string;
  refresh: string;
}

export interface LoginRequest {
  username: string;
  password: string;
  "g-recaptcha-response"?: string;
}

export interface TokenRefreshRequest {
  refresh: JwtTokenObtainPair["refresh"];
}

export type LoginResponse = JwtTokenObtainPair | MfaAuthenticationToken;

export interface ForgotPasswordRequest {
  username: string;
}

export interface CheckResetTokenRequest {
  token: string;
}

export interface PasswordResetResponse {
  detail?: string;
  status?: RequestStatus;
}

export interface ResetPasswordRequest {
  token: string;
  password: string;
}

export interface UpdatePasswordRequest {
  old_password: string;
  username: string;
  new_password: string;
}

/** MFA related types */

export type MfaMethod = "totp" | "backup" | "passkey";

export interface MfaOption {
  id: MfaMethod;
  label: string;
}

export interface PasswordRequest {
  password: string;
}

export interface TotpSetupResponse {
  uri: string;
  secret_key: string;
}

/** `passkey` is required to change TOTP once the user has a passkey. */
export interface TotpVerifyRequest {
  code: string;
  passkey?: PasskeyAssertion;
}

export interface TotpDisableRequest extends PasswordRequest {
  passkey?: PasskeyAssertion;
}

export interface BackupCodesResponse {
  backup_codes: string[];
}

export type MfaLoginRequest = { temp_token: string } & (
  | { method: Exclude<MfaMethod, "passkey">; code: string }
  | ({ method: "passkey" } & PasskeyAssertion)
);

export interface MfaAuthenticationToken {
  temp_token: string;
  /** Missing on backends without passkeys, where it is TOTP or a backup code. */
  methods?: MfaMethod[];
}
