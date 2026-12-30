import { HttpMethod, PaginatedResponse, Type } from "@/Utils/request/types";
import { JwtTokenObtainPair } from "@/types/auth/auth";
import {
  PasskeyAssertion,
  PasskeyCreationOptions,
  PasskeyRead,
  PasskeyReauthRequest,
  PasskeyRegisterRequest,
  PasskeyRenameRequest,
  PasskeyRequestOptions,
  PasskeySettingsRequest,
  PasskeyStatusResponse,
} from "@/types/auth/passkey";

export default {
  status: {
    path: "/api/v1/auth/passkey/status/",
    method: HttpMethod.GET,
    noAuth: true,
    TRes: Type<PasskeyStatusResponse>(),
  },
  loginOptions: {
    path: "/api/v1/auth/passkey/login/options/",
    method: HttpMethod.POST,
    noAuth: true,
    TBody: Type<void>(),
    TRes: Type<PasskeyRequestOptions>(),
  },
  loginVerify: {
    path: "/api/v1/auth/passkey/login/verify/",
    method: HttpMethod.POST,
    noAuth: true,
    TBody: Type<PasskeyAssertion>(),
    TRes: Type<JwtTokenObtainPair>(),
  },
  /** Second factor after a password sign-in; finish with `authApi.mfa.login`. */
  mfaOptions: {
    path: "/api/v1/mfa/passkey/options/",
    method: HttpMethod.POST,
    noAuth: true,
    TBody: Type<{ temp_token: string }>(),
    TRes: Type<PasskeyRequestOptions>(),
  },
  reauthenticateOptions: {
    path: "/api/v1/auth/passkey/reauthenticate/options/",
    method: HttpMethod.POST,
    TBody: Type<void>(),
    TRes: Type<PasskeyRequestOptions>(),
  },
  list: {
    path: "/api/v1/auth/passkey/",
    method: HttpMethod.GET,
    TRes: Type<PaginatedResponse<PasskeyRead>>(),
  },
  registerOptions: {
    path: "/api/v1/auth/passkey/register/options/",
    method: HttpMethod.POST,
    TBody: Type<PasskeyReauthRequest>(),
    TRes: Type<PasskeyCreationOptions>(),
  },
  registerVerify: {
    path: "/api/v1/auth/passkey/register/verify/",
    method: HttpMethod.POST,
    TBody: Type<PasskeyRegisterRequest>(),
    TRes: Type<PasskeyRead>(),
  },
  rename: {
    path: "/api/v1/auth/passkey/{id}/",
    method: HttpMethod.PATCH,
    TBody: Type<PasskeyRenameRequest>(),
    TRes: Type<PasskeyRead>(),
  },
  revoke: {
    path: "/api/v1/auth/passkey/{id}/revoke/",
    method: HttpMethod.POST,
    TBody: Type<PasskeyReauthRequest>(),
    TRes: Type<void>(),
  },
  updateSettings: {
    path: "/api/v1/auth/passkey/settings/",
    method: HttpMethod.POST,
    TBody: Type<PasskeySettingsRequest>(),
    TRes: Type<void>(),
  },
} as const;
