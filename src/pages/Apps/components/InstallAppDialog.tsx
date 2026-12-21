import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  BadgeCheck,
  Check,
  CircleCheck,
  Globe,
  Layers,
  Server,
  ShieldAlert,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";

import { cn } from "@/lib/utils";
import { AppConfigFields } from "@/pages/Apps/components/AppConfigFields";
import { AppIcon } from "@/pages/Apps/components/AppIcon";
import { PublisherName } from "@/pages/Apps/components/PublisherName";
import {
  AppRuntimeStatus,
  useInstallApp,
  useInstalledApps,
} from "@/pages/Apps/useAppStore";
import { AppStorePlugin } from "@/types/appStore/appStore";
import {
  buildPlugConfig,
  checkAppServer,
  getBlankConfigKeys,
  getHostname,
  resolveAppIconUrl,
} from "@/Utils/appStore";

interface InstallAppDialogProps {
  app: AppStorePlugin;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Review an app, fill in its settings and install it. */
export function InstallAppDialog({
  app,
  open,
  onOpenChange,
}: InstallAppDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-0 p-0 sm:max-w-lg">
        {open && <InstallFlow app={app} onClose={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}

type Step = "review" | "configure" | "done";

function InstallFlow({
  app,
  onClose,
}: {
  app: AppStorePlugin;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const defaults = app.frontend.config ?? {};
  const needsSettings = Object.keys(defaults).length > 0;
  const needsServer = !!app.backend?.healthCheck;

  const [step, setStep] = useState<Step>("review");
  const [values, setValues] = useState<Record<string, string>>(() => ({
    ...defaults,
  }));
  const [showErrors, setShowErrors] = useState(false);

  const serverCheck = useQuery({
    queryKey: ["app-store", "server-check", app.id],
    queryFn: () => checkAppServer(app),
    enabled: needsServer,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
  const isServerReady = !needsServer || serverCheck.data === true;

  const { mutate: install, isPending } = useInstallApp();
  const { installed } = useInstalledApps();
  const status = installed.find((entry) => entry.slug === app.id)?.status;

  const handleInstall = () => {
    if (getBlankConfigKeys(values).length > 0) {
      setShowErrors(true);
      setStep("configure");
      return;
    }
    const config = buildPlugConfig(app);
    install(
      { ...config, meta: { ...config.meta, config: values } },
      { onSuccess: () => setStep("done") },
    );
  };

  const iconUrl = resolveAppIconUrl(app);

  if (step === "done") {
    return (
      <>
        <div className="flex flex-col items-center gap-4 px-6 pt-10 pb-6 text-center">
          <div className="relative">
            <AppIcon src={iconUrl} size="lg" />
            <span className="absolute -right-2 -bottom-2 flex size-7 items-center justify-center rounded-full bg-green-600 text-white ring-4 ring-background animate-in zoom-in-50 duration-300">
              <Check className="size-4" strokeWidth={3} />
            </span>
          </div>
          <div className="space-y-1">
            <DialogTitle className="text-xl">
              {t("app_store_installed_title", { name: app.name })}
            </DialogTitle>
            <DialogDescription render={<div />}>
              <InstallStatusLine status={status} />
            </DialogDescription>
          </div>
        </div>
        <DialogFooter className="border-t border-border px-6 py-4">
          <Button onClick={onClose}>{t("done")}</Button>
        </DialogFooter>
      </>
    );
  }

  return (
    <>
      <DialogHeader className="border-b border-border px-6 pt-6 pb-4">
        <div className="flex items-center gap-4 pr-6">
          <AppIcon src={iconUrl} size="lg" />
          <div className="min-w-0 space-y-1 text-left">
            <DialogTitle className="truncate text-lg">
              {t("app_store_install_title", { name: app.name })}
            </DialogTitle>
            <DialogDescription render={<div />}>
              <PublisherName organisation={app.organisation} />
            </DialogDescription>
          </div>
        </div>
        {needsSettings && (
          <ol className="mt-4 flex items-center gap-2 text-xs font-medium">
            <StepPill index={1} active={step === "review"} done>
              {t("app_store_step_review")}
            </StepPill>
            <span aria-hidden className="h-px flex-1 bg-border" />
            <StepPill index={2} active={step === "configure"}>
              {t("app_store_step_settings")}
            </StepPill>
          </ol>
        )}
      </DialogHeader>

      <div className="max-h-[60vh] overflow-y-auto px-6 py-5">
        {step === "review" ? (
          <div className="space-y-4">
            <ul className="divide-y divide-border rounded-xl border border-border">
              {app.organisation.verified ? (
                <CheckRow
                  tone="pass"
                  icon={<BadgeCheck />}
                  title={t("app_store_check_verified")}
                  detail={app.organisation.name}
                />
              ) : (
                <CheckRow
                  tone="warn"
                  icon={<ShieldAlert />}
                  title={t("app_store_check_unverified")}
                  detail={t("app_store_check_unverified_detail", {
                    name: app.organisation.name,
                  })}
                />
              )}
              <CheckRow
                tone="info"
                icon={<Globe />}
                title={t("app_store_check_source", {
                  host: getHostname(app.frontend.url),
                })}
                detail={t("app_store_check_source_detail")}
              />
              {needsServer && (
                <CheckRow
                  tone={
                    serverCheck.isFetching
                      ? "running"
                      : isServerReady
                        ? "pass"
                        : "fail"
                  }
                  icon={<Server />}
                  title={
                    serverCheck.isFetching
                      ? t("app_store_check_server_running")
                      : isServerReady
                        ? t("app_store_check_server_ready")
                        : t("app_store_check_server_failed")
                  }
                  detail={
                    serverCheck.isFetching || isServerReady
                      ? t("app_store_check_server_detail")
                      : t("app_store_check_server_failed_detail")
                  }
                  action={
                    !serverCheck.isFetching &&
                    !isServerReady && (
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={() => serverCheck.refetch()}
                      >
                        {t("try_again")}
                      </Button>
                    )
                  }
                />
              )}
              {app.care_version && (
                <CheckRow
                  tone="info"
                  icon={<Layers />}
                  title={t("app_store_check_care_version", {
                    version: app.care_version,
                  })}
                  detail={
                    app.license &&
                    t("app_store_check_license", { license: app.license })
                  }
                />
              )}
            </ul>
            <p className="text-sm text-muted-foreground">
              {t("app_store_install_scope")}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              {t("app_store_settings_intro")}
            </p>
            <AppConfigFields
              values={values}
              defaults={defaults}
              showErrors={showErrors}
              onChange={(key, value) =>
                setValues((previous) => ({ ...previous, [key]: value }))
              }
            />
          </div>
        )}
      </div>

      <DialogFooter className="border-t border-border px-6 py-4">
        {step === "configure" ? (
          <Button variant="outline" onClick={() => setStep("review")}>
            {t("back")}
          </Button>
        ) : (
          <Button variant="outline" onClick={onClose}>
            {t("cancel")}
          </Button>
        )}
        {step === "review" && needsSettings ? (
          <Button
            disabled={!isServerReady}
            onClick={() => setStep("configure")}
          >
            {t("continue")}
          </Button>
        ) : (
          <Button
            disabled={!isServerReady || isPending}
            onClick={handleInstall}
          >
            {isPending && <Spinner />}
            {isPending ? t("installing") : t("install")}
          </Button>
        )}
      </DialogFooter>
    </>
  );
}

function StepPill({
  index,
  active,
  done,
  children,
}: {
  index: number;
  active: boolean;
  done?: boolean;
  children: ReactNode;
}) {
  return (
    <li
      aria-current={active ? "step" : undefined}
      className={cn(
        "flex items-center gap-2",
        active ? "text-foreground" : "text-muted-foreground",
      )}
    >
      <span
        className={cn(
          "flex size-5 items-center justify-center rounded-full border text-[11px]",
          active
            ? "border-primary bg-primary text-primary-foreground"
            : done
              ? "border-primary text-primary"
              : "border-border",
        )}
      >
        {done && !active ? <Check className="size-3" /> : index}
      </span>
      {children}
    </li>
  );
}

const TONES = {
  pass: "bg-green-100 text-green-700 dark:bg-green-500/15 dark:text-green-400",
  warn: "bg-orange-100 text-orange-700 dark:bg-orange-500/15 dark:text-orange-400",
  fail: "bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-400",
  info: "bg-muted-background text-muted-foreground",
  running: "bg-muted-background text-muted-foreground",
} as const;

function CheckRow({
  tone,
  icon,
  title,
  detail,
  action,
}: {
  tone: keyof typeof TONES;
  icon: ReactNode;
  title: string;
  detail?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <li className="flex items-start gap-3 p-3">
      <span
        className={cn(
          "flex size-8 shrink-0 items-center justify-center rounded-lg [&_svg]:size-4",
          TONES[tone],
        )}
      >
        {tone === "running" ? <Spinner /> : icon}
      </span>
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="text-sm font-medium wrap-break-word">{title}</p>
        {detail && (
          <p className="text-xs text-muted-foreground wrap-break-word">
            {detail}
          </p>
        )}
      </div>
      {action}
    </li>
  );
}

/** Follows the plugin engine as it loads the new app. */
function InstallStatusLine({ status }: { status?: AppRuntimeStatus }) {
  const { t } = useTranslation();

  if (status === "active") {
    return (
      <span className="flex items-center justify-center gap-1.5 text-sm text-green-700 dark:text-green-400">
        <CircleCheck className="size-4" />
        {t("app_store_installed_ready")}
      </span>
    );
  }
  if (status === "failed") {
    return (
      <span className="flex items-center justify-center gap-1.5 text-sm text-orange-700 dark:text-orange-400">
        <AlertTriangle className="size-4 shrink-0" />
        {t("app_store_installed_failed")}
      </span>
    );
  }
  return (
    <span className="flex items-center justify-center gap-1.5 text-sm text-muted-foreground">
      <Spinner />
      {t("app_store_installed_starting")}
    </span>
  );
}
