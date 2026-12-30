import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import CareIcon from "@/CAREUI/icons/CareIcon";

import { Button } from "@/components/ui/button";
import { UserProfileSection } from "@/components/Users/UserProfileSection";

import { PasswordDialog } from "@/components/Common/PasswordDialog";
import { userChildProps } from "@/components/Common/UserColumns";
import { BackupCodesDialog } from "@/components/Users/BackupCodesDialog";
import { TOTPSetupDialog } from "@/components/Users/TOTPSetupDialog";

import useAuthUser from "@/hooks/useAuthUser";
import { useOpenSignal } from "@/hooks/useOpenSignal";

import {
  BackupCodesResponse,
  TotpDisableRequest,
  TotpSetupResponse,
  TotpVerifyRequest,
} from "@/types/auth/auth";
import authApi from "@/types/auth/authApi";
import {
  passkeyErrorMessage,
  reauthenticateWithPasskey,
} from "@/Utils/passkey";
import mutate from "@/Utils/request/mutate";
import { HTTPError, StructuredError } from "@/Utils/request/types";

interface FromDialog {
  /** Aborts when the dialog that sent the change closes. */
  signal?: AbortSignal;
}

interface DialogState {
  password: boolean;
  setup: boolean;
  backupCodes: boolean;
  disable: boolean;
  regenerateConfirm: boolean;
}

export const TwoFactorAuth = ({ userData }: userChildProps) => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const authUser = useAuthUser();
  const hasPasskey = !!authUser.passkey_enabled;
  // `mfa_enabled` is also true for a user who only has a passkey.
  const totpEnabled = authUser.totp_enabled ?? userData.mfa_enabled;
  const [dialogState, setDialogState] = useState<DialogState>({
    password: false,
    setup: false,
    backupCodes: false,
    disable: false,
    regenerateConfirm: false,
  });
  const [verificationError, setVerificationError] = useState("");
  const [setupData, setSetupData] = useState<TotpSetupResponse | null>(null);
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [showRegenerateBackupCodes, setShowRegenerateBackupCodes] =
    useState(false);
  const [setupPasswordError, setSetupPasswordError] = useState("");
  const [disableError, setDisableError] = useState("");
  const [regeneratePasswordError, setRegeneratePasswordError] = useState("");

  const updateDialog = (key: keyof DialogState, value: boolean) => {
    setDialogState((prev) => ({ ...prev, [key]: value }));
  };

  const openPasswordDialog = () => updateDialog("password", true);
  const closePasswordDialog = () => updateDialog("password", false);
  const openSetupDialog = () => updateDialog("setup", true);
  const closeSetupDialog = () => updateDialog("setup", false);
  const openBackupCodes = () => updateDialog("backupCodes", true);
  const closeBackupCodes = () => updateDialog("backupCodes", false);
  const openDisableDialog = () => updateDialog("disable", true);
  const closeDisableDialog = () => updateDialog("disable", false);
  const openRegenerateConfirm = () => updateDialog("regenerateConfirm", true);
  const closeRegenerateConfirm = () => updateDialog("regenerateConfirm", false);

  const {
    password: showPasswordDialog,
    setup: showSetupDialog,
    backupCodes: showBackupCodes,
    disable: showDisableDialog,
    regenerateConfirm: showRegenerateConfirm,
  } = dialogState;

  const setupSignal = useOpenSignal(showSetupDialog);
  const disableSignal = useOpenSignal(showDisableDialog);

  const refreshUser = () => {
    queryClient.invalidateQueries({ queryKey: ["getUserDetails"] });
    queryClient.invalidateQueries({ queryKey: ["currentUser"] });
  };

  // A user with a passkey must also confirm a TOTP change with it.
  const passkeyProof = async (signal?: AbortSignal) => {
    signal?.throwIfAborted();
    return hasPasskey ? await reauthenticateWithPasskey(signal) : undefined;
  };

  const handleSetup = () => {
    openPasswordDialog();
  };

  const { mutate: setupTOTP, isPending: isSettingUp } = useMutation({
    mutationFn: mutate(authApi.totp.setup),
    onSuccess: (data: TotpSetupResponse) => {
      setSetupData(data);
      closePasswordDialog();
      openSetupDialog();
      setSetupPasswordError("");
      queryClient.invalidateQueries({ queryKey: ["getUserDetails"] });
    },
    onError: (error: HTTPError) => {
      const errors = error.cause as StructuredError;
      const errorMessage =
        errors?.password?.[0] ||
        errors?.message?.[0] ||
        t("two_factor_authentication_setup_error");
      setSetupPasswordError(errorMessage);
    },
  });

  const { mutate: verifyTOTP, isPending: isVerifying } = useMutation({
    mutationFn: async ({ signal, ...body }: TotpVerifyRequest & FromDialog) =>
      mutate(authApi.totp.verify)({
        ...body,
        passkey: await passkeyProof(signal),
      }),
    onSuccess: (data: BackupCodesResponse) => {
      if (data.backup_codes && Array.isArray(data.backup_codes)) {
        setBackupCodes(data.backup_codes);
        closeSetupDialog();
        openBackupCodes();
        setVerificationError("");
        toast.success(t("two_factor_authentication_enabled"));
        refreshUser();
      }
    },
    onError: (error: Error, { signal }) => {
      if (signal?.aborted) return;
      if (!(error instanceof HTTPError)) {
        setVerificationError(passkeyErrorMessage(error));
        return;
      }
      const errors = error.cause as StructuredError;
      const errorMessage =
        errors?.code?.[0] || t("two_factor_authentication_verify_error");
      setVerificationError(errorMessage);
    },
  });

  const { mutate: disableTOTP, isPending: isDisabling } = useMutation({
    mutationFn: async ({ signal, ...body }: TotpDisableRequest & FromDialog) =>
      mutate(authApi.totp.disable)({
        ...body,
        passkey: await passkeyProof(signal),
      }),
    onSuccess: () => {
      toast.success(t("two_factor_authentication_disabled_success"));
      closeDisableDialog();
      setDisableError("");
      refreshUser();
    },
    onError: (error: Error, { signal }) => {
      if (signal?.aborted) return;
      if (!(error instanceof HTTPError)) {
        setDisableError(passkeyErrorMessage(error));
        return;
      }
      const errors = error.cause as StructuredError;
      const errorMessage =
        errors?.password?.[0] || t("two_factor_authentication_disable_error");
      setDisableError(errorMessage);
    },
  });

  const { mutate: regenerateBackupCodes, isPending: isRegenerating } =
    useMutation({
      mutationFn: mutate(authApi.totp.regenerateBackupCodes),
      onSuccess: (data: BackupCodesResponse) => {
        setBackupCodes(data.backup_codes);
        closeRegenerateConfirm();
        setShowRegenerateBackupCodes(true);
        setRegeneratePasswordError("");
        toast.success(t("two_factor_authentication_backup_codes_regenerated"));
      },
      onError: (error: HTTPError) => {
        const errors = error.cause as StructuredError;
        const errorMessage =
          errors?.password?.[0] ||
          t("two_factor_authentication_backup_codes_error");
        setRegeneratePasswordError(errorMessage);
      },
    });

  // Update local state when MFA status changes
  useEffect(() => {
    if (!totpEnabled) {
      // Close all dialogs if TOTP is not enabled
      closePasswordDialog();
      closeSetupDialog();
      closeRegenerateConfirm();
      closeBackupCodes();
      closeDisableDialog();
    }
  }, [totpEnabled]);

  return (
    <>
      <UserProfileSection
        title={t("two_factor_authentication")}
        icon={ShieldCheck}
      >
        <div className="space-y-3">
          {!totpEnabled ? (
            <>
              <p className="text-sm text-soft-foreground">
                {hasPasskey
                  ? t("two_factor_authentication_not_active_with_passkey")
                  : t("two_factor_authentication_not_active")}
              </p>
              <Button
                onClick={handleSetup}
                variant="outline"
                className="w-fit max-w-full whitespace-normal text-left"
                disabled={isSettingUp}
              >
                {isSettingUp ? (
                  <>
                    <CareIcon
                      icon="l-spinner"
                      className="mr-2 size-4 animate-spin"
                    />
                  </>
                ) : (
                  t("two_factor_authentication_enable")
                )}
              </Button>
            </>
          ) : (
            <>
              <p className="text-sm text-soft-foreground">
                {t("two_factor_authentication_active")}
              </p>
              <div className="flex flex-col md:flex-row gap-2">
                <Button
                  variant="outline"
                  onClick={() => openRegenerateConfirm()}
                  disabled={isRegenerating}
                  className="w-auto max-w-full whitespace-normal"
                >
                  {isRegenerating ? (
                    <>
                      <CareIcon
                        icon="l-spinner"
                        className="mr-2 size-4 animate-spin"
                      />
                      <span>{t("regenerating")}</span>
                    </>
                  ) : (
                    <>
                      <CareIcon icon="l-refresh" className="mr-2 size-4" />
                      {t("two_factor_authentication_regenerating_codes")}
                    </>
                  )}
                </Button>
                <Button
                  variant="destructive"
                  onClick={() => openDisableDialog()}
                  className="hover:bg-red-600 w-auto"
                >
                  <CareIcon icon="l-shield" className="mr-2 size-4" />
                  {t("two_factor_authentication_disable")}
                </Button>
              </div>
            </>
          )}
        </div>
      </UserProfileSection>

      {/* Password Dialog for Setup */}
      <PasswordDialog
        open={showPasswordDialog}
        onOpenChange={(open) => {
          closePasswordDialog();
          if (!open) setSetupPasswordError("");
        }}
        onSubmit={(password) => setupTOTP({ password })}
        title={t("confirm_password")}
        description={t("please_enter_current_password")}
        error={setupPasswordError}
        isLoading={isSettingUp}
        buttonText={t("continue")}
        buttonClassName="bg-emerald-600 hover:bg-emerald-700"
      />

      {/* TOTP Setup Dialog */}
      {setupData && (
        <TOTPSetupDialog
          open={showSetupDialog}
          onOpenChange={(open) => {
            closeSetupDialog();
            if (!open) {
              setVerificationError("");
              setSetupData(null);
            }
          }}
          setupData={setupData}
          onVerify={(code) => verifyTOTP({ code, signal: setupSignal.current })}
          verificationError={verificationError}
          isVerifying={isVerifying}
        />
      )}

      {/* Backup Codes Display Dialog */}
      <BackupCodesDialog
        open={showBackupCodes || showRegenerateBackupCodes}
        onOpenChange={(open) => {
          if (!open) {
            closeBackupCodes();
            setShowRegenerateBackupCodes(false);
          }
        }}
        backupCodes={backupCodes}
        showRegenerateBackupCodes={showRegenerateBackupCodes}
      />

      {/* Password Dialog for Disable */}
      <PasswordDialog
        open={showDisableDialog}
        onOpenChange={(open) => {
          closeDisableDialog();
          if (!open) setDisableError("");
        }}
        onSubmit={(password) =>
          disableTOTP({ password, signal: disableSignal.current })
        }
        title={t("disable_two_factor_authentication")}
        description={
          hasPasskey
            ? t("disable_2fa_confirmation_with_passkey")
            : t("disable_2fa_confirmation")
        }
        error={disableError}
        isLoading={isDisabling}
        buttonText={t("confirm")}
        icon={
          <CareIcon
            icon="l-exclamation-triangle"
            className="text-orange-500 size-5"
          />
        }
        buttonVariant="destructive"
      />

      {/* Password Dialog for Regenerate */}
      <PasswordDialog
        open={showRegenerateConfirm}
        onOpenChange={(open) => {
          closeRegenerateConfirm();
          if (!open) setRegeneratePasswordError("");
        }}
        onSubmit={(password) => regenerateBackupCodes({ password })}
        title={t("regenerate_backup_codes")}
        description={t("regenerate_backup_codes_warning")}
        error={regeneratePasswordError}
        isLoading={isRegenerating}
        buttonText={t("regenerate")}
        icon={<CareIcon icon="l-refresh" className="text-primary-500 size-5" />}
        buttonVariant="destructive"
      />
    </>
  );
};
