import { zodResolver } from "@hookform/resolvers/zod";
import { browserSupportsWebAuthn } from "@simplewebauthn/browser";
import { useMutation } from "@tanstack/react-query";
import { REGEXP_ONLY_DIGITS } from "input-otp";
import { UserKey } from "lucide-react";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import * as z from "zod";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
} from "@/components/ui/form";
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from "@/components/ui/input-otp";
import { Spinner } from "@/components/ui/spinner";

import { AuthCard } from "@/components/Auth/AuthCard";
import { AuthLayout } from "@/components/Auth/AuthLayout";
import { otpErrorMessages } from "@/components/Auth/otpErrorMessages";

import { useAuthContext } from "@/hooks/useAuthUser";

import { readMfaChallenge } from "@/Utils/mfaChallenge";
import { getPasskeyAssertion, passkeyErrorMessage } from "@/Utils/passkey";
import mutate from "@/Utils/request/mutate";
import { navigate } from "@/lib/router/navigate";
import { MfaMethod, MfaOption } from "@/types/auth/auth";
import passkeyApi from "@/types/auth/passkeyApi";

/** A passkey is the quickest method, so start with it when it can work. */
function initialMethod(methods: MfaMethod[]): MfaMethod {
  if (methods.includes("passkey") && browserSupportsWebAuthn()) {
    return "passkey";
  }
  return methods.find((method) => method !== "passkey") ?? "passkey";
}

export const Authenticate = () => {
  const { t } = useTranslation();
  const [error, setError] = useState<string>("");
  const [challenge] = useState(readMfaChallenge);
  const temp_token = challenge?.temp_token;
  const methods = challenge?.methods ?? ["totp", "backup"];
  const [currentMethod, setCurrentMethod] = useState(() =>
    initialMethod(methods),
  );
  const [isPromptOpen, setIsPromptOpen] = useState(false);
  const { verifyMFA, isVerifyingMFA } = useAuthContext();
  const { mutateAsync: getPasskeyOptions } = useMutation({
    // An expired sign-in (401) goes to the global handler; the card shows the rest.
    mutationFn: mutate(passkeyApi.mfaOptions, {
      silent: (res) => res.status !== 401,
    }),
  });

  // Available MFA methods configuration
  const mfaOptions: MfaOption[] = [
    {
      id: "passkey",
      label: t("use_passkey"),
    },
    {
      id: "totp",
      label: t("use_auth_app"),
    },
    {
      id: "backup",
      label: t("use_backup_code"),
    },
    // Add more methods here as we make them available
  ];

  // Form validation schema
  const formSchema = z.object({
    code: z.string(),
  });

  // Initialize form
  const form = useForm({
    resolver: zodResolver(formSchema),
    defaultValues: {
      code: "",
    },
    mode: "onChange",
  });

  const codeValue = form.watch("code");

  useEffect(() => {
    if (!temp_token) {
      navigate({ to: "/login" });
    }
  }, [temp_token]);

  // Handle form submission
  const handleSubmit = form.handleSubmit(async (values) => {
    if (!temp_token || currentMethod === "passkey") return;

    try {
      await verifyMFA({
        method: currentMethod,
        code: values.code,
        temp_token,
      });
    } catch (err) {
      const { error } = otpErrorMessages(err);
      if (error) setError(error);
    }
  });

  const handlePasskey = async () => {
    if (!temp_token) return;
    setError("");
    setIsPromptOpen(true);
    try {
      const assertion = await getPasskeyAssertion(
        await getPasskeyOptions({ temp_token }),
      );
      await verifyMFA({ method: "passkey", temp_token, ...assertion });
    } catch (err) {
      setError(passkeyErrorMessage(err));
    } finally {
      setIsPromptOpen(false);
    }
  };

  // Get available alternative methods based on current method
  const alternativeMethods = mfaOptions.filter(
    ({ id }) => id !== currentMethod && methods.includes(id),
  );

  // Handle method change
  const handleMethodChange = (method: MfaMethod) => {
    setCurrentMethod(method);
    form.reset();
    setError("");
  };

  const codeLength = currentMethod === "backup" ? 8 : 6;
  const description = {
    passkey: t("passkey_second_factor_description"),
    backup: t("enter_recovery_code"),
    totp: t("enter_2fa_code"),
  }[currentMethod];

  return (
    <AuthLayout>
      <AuthCard
        title={t("authenticate_your_account")}
        description={description}
      >
        {currentMethod === "passkey" ? (
          <div className="grid gap-4">
            {error && <FieldError>{error}</FieldError>}
            <Button
              type="button"
              autoFocus
              focusableWhenDisabled
              disabled={isPromptOpen}
              onClick={handlePasskey}
            >
              {isPromptOpen ? (
                <Spinner data-icon="inline-start" aria-hidden="true" />
              ) : (
                <UserKey data-icon="inline-start" aria-hidden="true" />
              )}
              {t("continue_with_passkey")}
            </Button>
          </div>
        ) : (
          <>
            <Form {...form}>
              <form onSubmit={handleSubmit} className="grid gap-6">
                <FormField
                  control={form.control}
                  name="code"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t("code")}</FormLabel>
                      <FormControl>
                        <InputOTP
                          key={`otp-input-${currentMethod}`}
                          maxLength={codeLength}
                          pattern={REGEXP_ONLY_DIGITS}
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          pushPasswordManagerStrategy="none"
                          autoFocus
                          value={field.value}
                          onChange={field.onChange}
                          containerClassName="w-full"
                          className="w-full"
                        >
                          <InputOTPGroup className="w-full justify-between">
                            {Array.from({ length: codeLength }, (_, index) => (
                              <InputOTPSlot
                                key={index}
                                index={index}
                                className="h-12 min-w-0 flex-1 font-mono text-lg"
                              />
                            ))}
                          </InputOTPGroup>
                        </InputOTP>
                      </FormControl>
                    </FormItem>
                  )}
                />
                {error && <FieldError>{error}</FieldError>}
                <Button
                  type="submit"
                  disabled={isVerifyingMFA || codeValue.length < codeLength}
                >
                  {isVerifyingMFA && (
                    <Spinner data-icon="inline-start" aria-hidden="true" />
                  )}
                  {t("verify")}
                </Button>
              </form>
            </Form>

            <Alert variant="warning" role="note">
              <AlertDescription>{t("dont_share_code")}</AlertDescription>
            </Alert>
          </>
        )}

        <div className="flex flex-col items-center gap-1 pb-2">
          {currentMethod !== "backup" && alternativeMethods.length > 0 && (
            <p className="text-sm text-muted-foreground">
              {currentMethod === "passkey"
                ? t("cant_use_passkey")
                : t("cant_access_code")}
            </p>
          )}
          {alternativeMethods.map((method) => (
            <Button
              key={method.id}
              type="button"
              variant="link"
              onClick={() => handleMethodChange(method.id)}
            >
              {method.label}
            </Button>
          ))}
        </div>
      </AuthCard>
    </AuthLayout>
  );
};
