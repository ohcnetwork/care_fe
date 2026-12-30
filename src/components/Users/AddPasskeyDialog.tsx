import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";

import { PasskeyReauthForm } from "@/components/Users/PasskeyReauthForm";

import useAuthUser from "@/hooks/useAuthUser";
import { useOpenSignal } from "@/hooks/useOpenSignal";

import { createPasskey, passkeyErrorMessage } from "@/Utils/passkey";
import mutate from "@/Utils/request/mutate";
import { HTTPError } from "@/Utils/request/types";
import { PasskeyCreationOptions } from "@/types/auth/passkey";
import passkeyApi from "@/types/auth/passkeyApi";

export const PASSKEY_NAME_MAX_LENGTH = 100;

const DEVICE_NAMES: [RegExp, string][] = [
  [/iPhone/, "iPhone"],
  [/iPad/, "iPad"],
  [/Android/, "Android"],
  [/CrOS/, "Chromebook"],
  [/Windows/, "Windows"],
  [/Macintosh/, "Mac"],
  [/Linux/, "Linux"],
];

/** A first guess at a name that tells the user's passkeys apart. */
function suggestPasskeyName() {
  return (
    DEVICE_NAMES.find(([pattern]) => pattern.test(navigator.userAgent))?.[1] ??
    ""
  );
}

interface AddPasskeyDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function AddPasskeyDialog({
  open,
  onOpenChange,
}: AddPasskeyDialogProps) {
  const openSignal = useOpenSignal(open);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Password managers draw their prompt outside the dialog. */}
      <DialogContent onInteractOutside={(event) => event.preventDefault()}>
        <AddPasskeySteps
          openSignal={openSignal}
          onClose={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

interface AddPasskeyStepsProps {
  openSignal: RefObject<AbortSignal | undefined>;
  onClose: () => void;
}

/**
 * Confirm it's you, then name and create the passkey. These are two steps
 * because Safari opens each passkey prompt only from a click of its own, and
 * a user who already has a passkey gets a prompt in both.
 */
function AddPasskeySteps({ openSignal, onClose }: AddPasskeyStepsProps) {
  const { t } = useTranslation();
  const [options, setOptions] = useState<PasskeyCreationOptions>();

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("add_passkey")}</DialogTitle>
        <DialogDescription>
          {options
            ? t("add_passkey_create_description")
            : t("add_passkey_confirm_description")}
        </DialogDescription>
      </DialogHeader>
      {options ? (
        <CreatePasskeyForm
          openSignal={openSignal}
          options={options}
          onRefused={() => setOptions(undefined)}
          onClose={onClose}
        />
      ) : (
        <PasskeyReauthForm
          openSignal={openSignal}
          confirmLabel={t("continue")}
          onConfirm={async (proof) =>
            setOptions(
              await mutate(passkeyApi.registerOptions, { silent: true })(proof),
            )
          }
          onCancel={onClose}
        />
      )}
    </>
  );
}

interface CreatePasskeyFormProps extends AddPasskeyStepsProps {
  options: PasskeyCreationOptions;
  /** The server refused the passkey, so these options can't be used again. */
  onRefused: () => void;
}

function CreatePasskeyForm({
  openSignal,
  options,
  onRefused,
  onClose,
}: CreatePasskeyFormProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const isFirstPasskey = !useAuthUser().passkey_enabled;
  const [name, setName] = useState(suggestPasskeyName);
  const [allowPasswordless, setAllowPasswordless] = useState(true);
  const [showMissing, setShowMissing] = useState(false);
  const nameMissing = showMissing && !name.trim();

  const {
    mutate: create,
    isPending,
    error,
  } = useMutation({
    mutationFn: async (signal: AbortSignal | undefined) =>
      mutate(passkeyApi.registerVerify)({
        ...(await createPasskey(options, signal)),
        name: name.trim(),
        // Later passkeys keep the setting that the Security tab shows.
        allow_passwordless: isFirstPasskey ? allowPasswordless : undefined,
      }),
    onSuccess: (_, signal) => {
      toast.success(t("passkey_added"));
      queryClient.invalidateQueries({ queryKey: ["passkeys"] });
      queryClient.invalidateQueries({ queryKey: ["currentUser"] });
      // After a cancel, the dialog can be open again to add another passkey.
      if (!signal?.aborted) onClose();
    },
    onError: (error) => {
      if (error instanceof HTTPError) onRefused();
    },
  });

  const handleSubmit = (event: React.SubmitEvent) => {
    event.preventDefault();
    if (!name.trim()) {
      setShowMissing(true);
      return;
    }
    create(openSignal.current);
  };

  return (
    <form noValidate className="grid gap-4" onSubmit={handleSubmit}>
      <Field data-invalid={nameMissing}>
        <FieldLabel htmlFor="passkey-name">{t("name")}</FieldLabel>
        <Input
          id="passkey-name"
          autoFocus
          maxLength={PASSKEY_NAME_MAX_LENGTH}
          value={name}
          onChange={(event) => setName(event.target.value)}
          aria-invalid={nameMissing}
          aria-describedby="passkey-name-hint"
        />
        <FieldDescription id="passkey-name-hint">
          {t("passkey_name_hint")}
        </FieldDescription>
        {nameMissing && <FieldError>{t("name_is_required")}</FieldError>}
      </Field>

      {isFirstPasskey && (
        <Field orientation="horizontal">
          <FieldContent>
            <FieldLabel htmlFor="passkey-passwordless">
              {t("passwordless_sign_in")}
            </FieldLabel>
            <FieldDescription id="passkey-passwordless-hint">
              {allowPasswordless
                ? t("passwordless_sign_in_on")
                : t("passwordless_sign_in_off")}
            </FieldDescription>
          </FieldContent>
          <Switch
            id="passkey-passwordless"
            checked={allowPasswordless}
            onCheckedChange={setAllowPasswordless}
            aria-describedby="passkey-passwordless-hint"
          />
        </Field>
      )}

      {error && <FieldError>{passkeyErrorMessage(error)}</FieldError>}

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          {t("cancel")}
        </Button>
        <Button type="submit" disabled={isPending} focusableWhenDisabled>
          {isPending && <Spinner data-icon="inline-start" aria-hidden="true" />}
          {t("create_passkey")}
        </Button>
      </DialogFooter>
    </form>
  );
}
