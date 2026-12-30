import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  EllipsisVertical,
  Pencil,
  Plus,
  Trash2,
  TriangleAlert,
  UserKey,
} from "lucide-react";
import { useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";

import {
  AddPasskeyDialog,
  PASSKEY_NAME_MAX_LENGTH,
} from "@/components/Users/AddPasskeyDialog";
import { PasskeyReauthForm } from "@/components/Users/PasskeyReauthForm";
import { UserProfileEmptyState } from "@/components/Users/UserProfileEmptyState";
import { UserProfileSection } from "@/components/Users/UserProfileSection";

import useAuthUser, { useAuthContext } from "@/hooks/useAuthUser";
import { useOpenSignal } from "@/hooks/useOpenSignal";
import { usePasskeysAvailable } from "@/hooks/usePasskeysAvailable";

import { LocalStorageKeys } from "@/common/constants";

import { readJwtClaims } from "@/Utils/jwt";
import mutate from "@/Utils/request/mutate";
import query from "@/Utils/request/query";
import { PasskeyRead, PasskeyReauthRequest } from "@/types/auth/passkey";
import passkeyApi from "@/types/auth/passkeyApi";

/** The passkey this session signed in with. Revoking it ends the session. */
function readSessionPasskeyId() {
  return readJwtClaims(localStorage.getItem(LocalStorageKeys.accessToken))
    ?.passkey_id;
}

/** The signed-in user's passkeys, in the Security tab. */
export function PasskeySection() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { signOut } = useAuthContext();
  const { id: userId, totp_enabled, allow_passwordless } = useAuthUser();
  const passkeysAvailable = usePasskeysAvailable();
  const [isAdding, setIsAdding] = useState(false);
  const [toRename, setToRename] = useState<PasskeyRead>();
  const [toRevoke, setToRevoke] = useState<PasskeyRead>();
  const [isChangingPasswordless, setIsChangingPasswordless] = useState(false);
  const renameSignal = useOpenSignal(!!toRename);
  const revokeSignal = useOpenSignal(!!toRevoke);
  const passwordlessSignal = useOpenSignal(isChangingPasswordless);

  const { data, isError, refetch } = useQuery({
    queryKey: ["passkeys", userId],
    queryFn: query(passkeyApi.list, {
      queryParams: { limit: 100 },
      silent: true,
    }),
    enabled: passkeysAvailable,
  });

  if (!passkeysAvailable) return null;

  const passkeys = data?.results;
  const sessionPasskeyId = readSessionPasskeyId();
  const isOnlyPasskey = passkeys?.length === 1;

  const revoke = async (passkey: PasskeyRead, proof: PasskeyReauthRequest) => {
    await mutate(passkeyApi.revoke, {
      pathParams: { id: passkey.id },
      silent: true,
    })(proof);
    toast.success(t("passkey_revoked"));
    // After a cancel, the dialog of another passkey can be open. It stays open.
    setToRevoke((shown) => (shown?.id === passkey.id ? undefined : shown));
    if (passkey.id === sessionPasskeyId) {
      await signOut();
      return;
    }
    queryClient.invalidateQueries({ queryKey: ["passkeys"] });
    queryClient.invalidateQueries({ queryKey: ["currentUser"] });
  };

  return (
    <UserProfileSection
      title={t("passkeys")}
      description={t("passkeys_description")}
      icon={UserKey}
      action={
        !!passkeys?.length && (
          <Button
            variant="outline"
            className="shrink-0"
            onClick={() => setIsAdding(true)}
          >
            <Plus data-icon="inline-start" aria-hidden="true" />
            {t("add_passkey")}
          </Button>
        )
      }
    >
      {isError ? (
        <Alert variant="destructive">
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
            {t("passkeys_load_error")}
            <Button variant="outline" size="sm" onClick={() => refetch()}>
              {t("try_again")}
            </Button>
          </AlertDescription>
        </Alert>
      ) : !passkeys ? (
        <Skeleton className="h-16 w-full" />
      ) : passkeys.length === 0 ? (
        <UserProfileEmptyState
          icon={UserKey}
          title={t("no_passkeys")}
          description={t("no_passkeys_description")}
          actionLabel={t("add_passkey")}
          onAction={() => setIsAdding(true)}
        />
      ) : (
        <div className="space-y-4">
          <ItemGroup className="gap-0 divide-y rounded-md border">
            {passkeys.map((passkey) => (
              <Item
                key={passkey.id}
                role="listitem"
                size="sm"
                className="flex-nowrap rounded-none border-0"
              >
                <ItemMedia variant="icon">
                  <UserKey
                    className="text-muted-foreground"
                    aria-hidden="true"
                  />
                </ItemMedia>
                <ItemContent className="min-w-0 flex-row flex-wrap items-center gap-x-2">
                  <ItemTitle className="line-clamp-2 wrap-anywhere">
                    {passkey.name}
                  </ItemTitle>
                  {passkey.id === sessionPasskeyId && (
                    <Badge variant="secondary">
                      {t("passkey_current_session")}
                    </Badge>
                  )}
                </ItemContent>
                <ItemActions>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={t("more_actions_for", {
                          name: passkey.name,
                        })}
                      >
                        <EllipsisVertical aria-hidden="true" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => setToRename(passkey)}>
                        <Pencil aria-hidden="true" />
                        {t("rename")}
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        variant="destructive"
                        onClick={() => setToRevoke(passkey)}
                      >
                        <Trash2 aria-hidden="true" />
                        {t("revoke")}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </ItemActions>
              </Item>
            ))}
          </ItemGroup>

          <Field orientation="horizontal">
            <FieldContent>
              <FieldLabel htmlFor="passwordless-sign-in">
                {t("passwordless_sign_in")}
              </FieldLabel>
              <FieldDescription id="passwordless-sign-in-hint">
                {allow_passwordless
                  ? t("passwordless_sign_in_on")
                  : t("passwordless_sign_in_off")}
              </FieldDescription>
            </FieldContent>
            <Switch
              id="passwordless-sign-in"
              checked={!!allow_passwordless}
              onCheckedChange={() => setIsChangingPasswordless(true)}
              aria-describedby="passwordless-sign-in-hint"
            />
          </Field>

          {isOnlyPasskey && !totp_enabled && (
            <Alert variant="warning" role="note">
              <TriangleAlert aria-hidden="true" />
              <AlertTitle>{t("passkey_no_backup")}</AlertTitle>
              <AlertDescription>
                {t("passkey_no_backup_description")}
              </AlertDescription>
            </Alert>
          )}
        </div>
      )}

      <AddPasskeyDialog open={isAdding} onOpenChange={setIsAdding} />

      <Dialog
        open={!!toRename}
        onOpenChange={(open) => !open && setToRename(undefined)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("rename_passkey")}</DialogTitle>
          </DialogHeader>
          {toRename && (
            <RenamePasskeyForm
              passkey={toRename}
              openSignal={renameSignal}
              onClose={() => setToRename(undefined)}
            />
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={isChangingPasswordless}
        onOpenChange={setIsChangingPasswordless}
      >
        <DialogContent onInteractOutside={(event) => event.preventDefault()}>
          <DialogHeader>
            <DialogTitle>
              {allow_passwordless
                ? t("turn_off_passwordless_sign_in")
                : t("turn_on_passwordless_sign_in")}
            </DialogTitle>
            <DialogDescription>
              {allow_passwordless
                ? t("passwordless_sign_in_off")
                : t("passwordless_sign_in_on")}
            </DialogDescription>
          </DialogHeader>
          <PasskeyReauthForm
            openSignal={passwordlessSignal}
            confirmLabel={allow_passwordless ? t("turn_off") : t("turn_on")}
            onConfirm={async (reauth) => {
              await mutate(passkeyApi.updateSettings, { silent: true })({
                allow_passwordless: !allow_passwordless,
                reauth,
              });
              await queryClient.invalidateQueries({
                queryKey: ["currentUser"],
              });
              setIsChangingPasswordless(false);
            }}
            onCancel={() => setIsChangingPasswordless(false)}
          />
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!toRevoke}
        onOpenChange={(open) => !open && setToRevoke(undefined)}
      >
        <DialogContent onInteractOutside={(event) => event.preventDefault()}>
          <DialogHeader>
            <DialogTitle>
              {t("revoke_passkey_title", { name: toRevoke?.name })}
            </DialogTitle>
            <DialogDescription>
              {toRevoke?.id === sessionPasskeyId
                ? t("revoke_passkey_description_current_session")
                : t("revoke_passkey_description")}
            </DialogDescription>
          </DialogHeader>
          {toRevoke && (
            <PasskeyReauthForm
              openSignal={revokeSignal}
              confirmLabel={t("revoke_passkey")}
              confirmVariant="destructive-solid"
              onConfirm={(proof) => revoke(toRevoke, proof)}
              onCancel={() => setToRevoke(undefined)}
            />
          )}
        </DialogContent>
      </Dialog>
    </UserProfileSection>
  );
}

interface RenamePasskeyFormProps {
  passkey: PasskeyRead;
  openSignal: RefObject<AbortSignal | undefined>;
  onClose: () => void;
}

function RenamePasskeyForm({
  passkey,
  openSignal,
  onClose,
}: RenamePasskeyFormProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [name, setName] = useState(passkey.name);
  const nameMissing = !name.trim();

  const { mutate: rename, isPending } = useMutation({
    // The signal comes from the submit, as in `PasskeyReauthForm`.
    mutationFn: async ({
      name,
      signal,
    }: {
      name: string;
      signal?: AbortSignal;
    }) => {
      signal?.throwIfAborted();
      return mutate(passkeyApi.rename, { pathParams: { id: passkey.id } })({
        name,
      });
    },
    onSuccess: (_, { signal }) => {
      toast.success(t("passkey_renamed"));
      queryClient.invalidateQueries({ queryKey: ["passkeys"] });
      // After a cancel, the dialog can be open again with a new name.
      if (!signal?.aborted) onClose();
    },
  });

  return (
    <form
      noValidate
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (nameMissing) return;
        rename({ name: name.trim(), signal: openSignal.current });
      }}
    >
      <Field data-invalid={nameMissing}>
        <FieldLabel htmlFor="rename-passkey">{t("name")}</FieldLabel>
        <Input
          id="rename-passkey"
          autoFocus
          maxLength={PASSKEY_NAME_MAX_LENGTH}
          value={name}
          onChange={(event) => setName(event.target.value)}
          aria-invalid={nameMissing}
        />
        {nameMissing && <FieldError>{t("name_is_required")}</FieldError>}
      </Field>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          {t("cancel")}
        </Button>
        <Button type="submit" disabled={isPending} focusableWhenDisabled>
          {isPending && <Spinner data-icon="inline-start" aria-hidden="true" />}
          {t("rename_passkey")}
        </Button>
      </DialogFooter>
    </form>
  );
}
