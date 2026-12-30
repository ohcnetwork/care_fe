import { useMutation } from "@tanstack/react-query";
import { REGEXP_ONLY_DIGITS } from "input-otp";
import { useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";

import { Button, ButtonVariant } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from "@/components/ui/input-otp";
import { PasswordInput } from "@/components/ui/input-password";
import { Spinner } from "@/components/ui/spinner";
import { Muted } from "@/components/ui/typography";

import useAuthUser from "@/hooks/useAuthUser";

import {
  passkeyErrorMessage,
  reauthenticateWithPasskey,
} from "@/Utils/passkey";
import { PasskeyReauthRequest } from "@/types/auth/passkey";

const CODE_LENGTH = 6;

interface PasskeyReauthFormProps {
  /** From `useOpenSignal` of the dialog: closing it stops the change. */
  openSignal: RefObject<AbortSignal | undefined>;
  confirmLabel: string;
  confirmVariant?: ButtonVariant;
  /** Sends the proof. Pass `silent: true` to it: this form shows its errors. */
  onConfirm: (proof: PasskeyReauthRequest) => Promise<unknown>;
  onCancel: () => void;
}

/**
 * The "confirm it's you" step of a passkey change, for the body of a dialog.
 * It asks for what the backend accepts from this user: an existing passkey,
 * the password with an authenticator app code, or only the password while the
 * user has neither.
 */
export function PasskeyReauthForm({
  openSignal,
  confirmLabel,
  confirmVariant,
  onConfirm,
  onCancel,
}: PasskeyReauthFormProps) {
  const { t } = useTranslation();
  const { passkey_enabled: hasPasskey, totp_enabled: hasTotp } = useAuthUser();
  const [prefersPassword, setPrefersPassword] = useState(false);
  const usePasskey = !!hasPasskey && !prefersPassword;
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [showMissing, setShowMissing] = useState(false);

  const {
    mutate: confirm,
    isPending,
    error,
    reset,
  } = useMutation({
    // Offline, this waits for the connection. By then the dialog can be closed,
    // or open again for another change, so the signal comes from the submit.
    mutationFn: async (signal: AbortSignal | undefined) => {
      signal?.throwIfAborted();
      return onConfirm(
        usePasskey
          ? await reauthenticateWithPasskey(signal)
          : { password, code },
      );
    },
  });

  const passwordMissing = !password;
  const codeMissing = !!hasTotp && code.length < CODE_LENGTH;

  const handleSubmit = (event: React.SubmitEvent) => {
    event.preventDefault();
    if (!usePasskey && (passwordMissing || codeMissing)) {
      setShowMissing(true);
      return;
    }
    confirm(openSignal.current);
  };

  return (
    <form noValidate className="grid gap-4" onSubmit={handleSubmit}>
      {usePasskey ? (
        <Muted>{t("passkey_confirm_next")}</Muted>
      ) : (
        <>
          <Field data-invalid={showMissing && passwordMissing}>
            <FieldLabel htmlFor="reauth-password">{t("password")}</FieldLabel>
            <PasswordInput
              id="reauth-password"
              autoComplete="current-password"
              autoFocus
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              aria-invalid={showMissing && passwordMissing}
            />
            {showMissing && passwordMissing && (
              <FieldError>{t("field_required")}</FieldError>
            )}
          </Field>
          {hasTotp && (
            <Field data-invalid={showMissing && codeMissing}>
              <FieldLabel htmlFor="reauth-code">
                {t("authenticator_app_code")}
              </FieldLabel>
              <InputOTP
                id="reauth-code"
                maxLength={CODE_LENGTH}
                pattern={REGEXP_ONLY_DIGITS}
                inputMode="numeric"
                autoComplete="one-time-code"
                pushPasswordManagerStrategy="none"
                value={code}
                onChange={setCode}
              >
                <InputOTPGroup>
                  {Array.from({ length: CODE_LENGTH }, (_, index) => (
                    <InputOTPSlot key={index} index={index} />
                  ))}
                </InputOTPGroup>
              </InputOTP>
              {showMissing && codeMissing && (
                <FieldError>{t("enter_2fa_code")}</FieldError>
              )}
            </Field>
          )}
        </>
      )}

      {error && <FieldError>{passkeyErrorMessage(error)}</FieldError>}

      {hasPasskey && hasTotp && (
        <Button
          type="button"
          variant="link"
          className="h-auto justify-self-start p-0 text-start whitespace-normal"
          disabled={isPending}
          onClick={() => {
            reset();
            setPrefersPassword(usePasskey);
          }}
        >
          {usePasskey ? t("use_password_and_code_instead") : t("use_passkey")}
        </Button>
      )}

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>
          {t("cancel")}
        </Button>
        <Button
          type="submit"
          variant={confirmVariant}
          disabled={isPending}
          focusableWhenDisabled
        >
          {isPending && <Spinner data-icon="inline-start" aria-hidden="true" />}
          {confirmLabel}
        </Button>
      </DialogFooter>
    </form>
  );
}
