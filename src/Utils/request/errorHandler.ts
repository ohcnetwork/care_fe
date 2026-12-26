import { t } from "i18next";
import { toast } from "sonner";

import * as Notifications from "@/Utils/Notifications";
import { HTTPError, StructuredError } from "@/Utils/request/types";
import { navigate } from "@/lib/router/navigate";

/**
 * `toast.error` with an id from the text, so the same error from many failing
 * queries shows one toast instead of a stack of copies.
 */
function toastError(
  message: string,
  options?: { description?: string; duration?: number },
) {
  toast.error(message, {
    ...options,
    id: `http-error:${message}:${options?.description ?? ""}`,
  });
}

export function handleHttpError(error: Error) {
  // Skip handling silent errors and AbortError
  if (("silent" in error && error.silent) || error.name === "AbortError") {
    return;
  }

  if (!(error instanceof HTTPError)) {
    toastError(error.message || t("something_went_wrong"));
    return;
  }

  const cause = error.cause;

  if (isNotFound(error)) {
    toastError((cause?.detail as string) || t("not_found"));
    return;
  }

  if (contentTooLarge(error)) {
    toastError(t("file_too_large"));
    return;
  }

  if (isSessionExpired(cause)) {
    handleSessionExpired();
    return;
  }

  if (isBadRequest(error)) {
    if (Array.isArray(cause)) {
      let handled = false;
      for (const obj of cause) {
        const errs = obj.errors;
        if (isPydanticError(errs)) {
          handled = true;
          handlePydanticErrors(errs);
          continue;
        }
      }
      if (handled) return;
    }

    const errs = cause?.errors;
    if (isPydanticError(errs)) {
      handlePydanticErrors(errs);
      return;
    }

    if (isStructuredError(cause)) {
      handleStructuredErrors(cause);
      return;
    }

    // eslint-disable-next-line @typescript-eslint/no-deprecated
    Notifications.BadRequest({ errs });
    return;
  }

  toastError((cause?.detail as string) || t("something_went_wrong"));
}

function isSessionExpired(error: HTTPError["cause"]) {
  return (
    // If Authorization header is not valid
    error?.code === "token_not_valid" ||
    // If Authorization header is not provided
    error?.detail === "Authentication credentials were not provided."
  );
}

// Every query that fails with an expired session lands here, often in the
// same tick. Navigate once.
let sessionExpiredRedirectPending = false;

function handleSessionExpired() {
  if (
    sessionExpiredRedirectPending ||
    location.pathname.startsWith("/session-expired")
  ) {
    return;
  }
  sessionExpiredRedirectPending = true;
  // ponytail: time-based reset; the user can sign in again and expire later.
  setTimeout(() => {
    sessionExpiredRedirectPending = false;
  }, 1000);
  const search = new URLSearchParams({ redirect: window.location.href });
  navigate({ href: `/session-expired?${search}` });
}

function isBadRequest(error: HTTPError) {
  return error.status === 400 || error.status === 406;
}

function isNotFound(error: HTTPError) {
  return error.status === 404;
}

function contentTooLarge(error: HTTPError) {
  return error.status === 413;
}

type PydanticError = {
  type: string;
  loc?: (string | number)[];
  msg: string | Record<string, string>;
  input?: unknown;
  url?: string;
};

function isStructuredError(err: HTTPError["cause"]): err is StructuredError {
  return typeof err === "object" && !Array.isArray(err);
}

function handleStructuredErrors(cause: StructuredError) {
  for (const value of Object.values(cause)) {
    if (Array.isArray(value)) {
      value.forEach((err: unknown) => {
        if (typeof err === "string") {
          toastError(err);
        } else if (err && typeof err === "object") {
          // Handle object errors - extract meaningful error messages
          const errorObj = err as Record<string, unknown>;
          const errorFields = ["detail", "msg", "error", "message"] as const;
          const errorMessage = errorFields
            .map((field) => errorObj[field])
            .find(
              (message): message is string =>
                typeof message === "string" && message.length > 0,
            );

          toastError(errorMessage || t("something_went_wrong"));
        }
      });
      return;
    }
    if (typeof value === "string") {
      toastError(value);
      return;
    }
  }
}

function isPydanticError(errors: unknown): errors is PydanticError[] {
  return (
    Array.isArray(errors) &&
    errors.every(
      (error) => typeof error === "object" && error !== null && "type" in error,
    )
  );
}

function handlePydanticErrors(errors: PydanticError[]) {
  errors.map(({ type, loc, msg }) => {
    const message = typeof msg === "string" ? msg : Object.values(msg)[0];
    if (!loc?.length) {
      toastError(message);
      return;
    }
    type = type
      .replace("_", " ")
      .replace(/\b\w/g, (char) => char.toUpperCase());
    toastError(message, {
      description: `${type}: '${loc.map((part) => (typeof part === "number" ? part + 1 : part)).join(".")}'`,
      duration: 8000,
    });
  });
}
