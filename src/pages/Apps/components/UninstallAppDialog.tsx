import { Trans, useTranslation } from "react-i18next";
import { toast } from "sonner";

import ConfirmActionDialog from "@/components/Common/ConfirmActionDialog";

import {
  getInstalledAppName,
  InstalledApp,
  useUninstallApp,
} from "@/pages/Apps/useAppStore";

/** Confirm, then uninstall an app for everyone on this CARE. */
export function UninstallAppDialog({
  app,
  open,
  onOpenChange,
  onUninstalled,
}: {
  app?: InstalledApp;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUninstalled?: () => void;
}) {
  const { t } = useTranslation();
  const { mutate: uninstall, isPending } = useUninstallApp();
  const name = app ? getInstalledAppName(app) : "";

  return (
    <ConfirmActionDialog
      open={open && !!app}
      onOpenChange={onOpenChange}
      title={t("app_store_uninstall_confirm_title", { name })}
      description={
        <Trans
          i18nKey="app_store_uninstall_confirm_description"
          values={{ name }}
          components={{ strong: <strong /> }}
        />
      }
      confirmText={t("app_store_uninstall")}
      variant="destructive"
      disabled={isPending}
      onConfirm={() =>
        app &&
        uninstall(app.slug, {
          onSuccess: () => {
            toast.success(t("app_store_uninstalled_toast", { name }));
            onOpenChange(false);
            onUninstalled?.();
          },
        })
      }
    />
  );
}
