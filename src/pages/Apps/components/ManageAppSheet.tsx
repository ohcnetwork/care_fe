import { Lock, Trash2 } from "lucide-react";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";

import { AppConfigFields } from "@/pages/Apps/components/AppConfigFields";
import { AppIcon } from "@/pages/Apps/components/AppIcon";
import {
  AppSourceBadge,
  AppStatusBadge,
} from "@/pages/Apps/components/AppStatusBadge";
import { UninstallAppDialog } from "@/pages/Apps/components/UninstallAppDialog";
import {
  getInstalledAppName,
  InstalledApp,
  useSaveApp,
} from "@/pages/Apps/useAppStore";
import { PlugConfigMeta } from "@/types/plugConfig";
import { resolveAppIconUrl } from "@/Utils/appStore";

interface ManageAppSheetProps {
  app?: InstalledApp;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUninstalled?: () => void;
}

/** Change an installed app's settings, or uninstall it. */
export function ManageAppSheet({
  app,
  open,
  onOpenChange,
  onUninstalled,
}: ManageAppSheetProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent size="md">
        {app && (
          <ManageApp
            key={app.slug}
            app={app}
            onClose={() => onOpenChange(false)}
            onUninstalled={onUninstalled}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}

const toStringRecord = (value: unknown): Record<string, string> =>
  Object.fromEntries(
    Object.entries((value as Record<string, unknown>) ?? {}).map(
      ([key, entry]) => [key, String(entry ?? "")],
    ),
  );

function ManageApp({
  app,
  onClose,
  onUninstalled,
}: {
  app: InstalledApp;
  onClose: () => void;
  onUninstalled?: () => void;
}) {
  const { t } = useTranslation();
  const { config, storeApp } = app;
  const name = getInstalledAppName(app);
  const isReadOnly = config.isReadOnly;
  // Store apps edit their settings; custom apps edit the whole config.
  const editsSettings = !!storeApp || isReadOnly;

  const defaults = storeApp?.frontend.config ?? {};
  const initialValues = {
    ...defaults,
    ...toStringRecord(config.meta.config),
  };
  const initialMeta = JSON.stringify(config.meta, null, 2);

  const [values, setValues] = useState(initialValues);
  const [rawMeta, setRawMeta] = useState(initialMeta);
  const [metaError, setMetaError] = useState<string>();
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);

  const { mutate: save, isPending: isSaving } = useSaveApp();

  const isDirty = editsSettings
    ? JSON.stringify(values) !== JSON.stringify(initialValues)
    : rawMeta !== initialMeta;

  const handleSave = () => {
    let meta: PlugConfigMeta = { ...config.meta, config: values };
    if (!editsSettings) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawMeta);
      } catch {
        parsed = undefined;
      }
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        setMetaError(t("invalid_meta_json"));
        return;
      }
      meta = parsed as PlugConfigMeta;
    }
    save(
      { slug: app.slug, meta },
      {
        onSuccess: () => {
          toast.success(t("app_store_saved_toast", { name }));
          onClose();
        },
      },
    );
  };

  return (
    <>
      <SheetHeader>
        <div className="flex items-center gap-3 pr-8">
          <AppIcon
            src={storeApp && resolveAppIconUrl(storeApp)}
            alt=""
            size="md"
          />
          <div className="min-w-0 space-y-1">
            <SheetTitle className="truncate">{name}</SheetTitle>
            <SheetDescription render={<div />}>
              <span className="flex flex-wrap items-center gap-1.5">
                <AppStatusBadge status={app.status} />
                <AppSourceBadge app={app} />
              </span>
            </SheetDescription>
          </div>
        </div>
      </SheetHeader>

      <SheetBody>
        <div className="space-y-8">
          <Section title={t("settings")}>
            {isReadOnly && (
              <p className="flex items-start gap-2 rounded-lg bg-muted-background p-3 text-sm text-muted-foreground">
                <Lock className="mt-0.5 size-4 shrink-0" />
                {t("app_store_built_in_note")}
              </p>
            )}
            {editsSettings ? (
              Object.keys(values).length > 0 ? (
                <AppConfigFields
                  values={values}
                  defaults={defaults}
                  disabled={isReadOnly}
                  onChange={(key, value) =>
                    setValues((previous) => ({ ...previous, [key]: value }))
                  }
                />
              ) : (
                <p className="text-sm text-muted-foreground">
                  {t("app_store_no_settings")}
                </p>
              )
            ) : (
              <div className="space-y-1.5">
                <label htmlFor="app-meta" className="text-sm font-medium">
                  {t("app_store_custom_config_label")}
                </label>
                <Textarea
                  id="app-meta"
                  value={rawMeta}
                  onChange={(event) => {
                    setRawMeta(event.target.value);
                    setMetaError(undefined);
                  }}
                  rows={12}
                  spellCheck={false}
                  aria-invalid={!!metaError || undefined}
                  className="field-sizing-fixed font-mono text-xs"
                />
                {metaError && (
                  <p className="text-xs text-destructive">{metaError}</p>
                )}
              </div>
            )}
          </Section>

          <Section title={t("app_store_source")}>
            <dl className="divide-y divide-border rounded-lg border border-border text-sm">
              <SourceRow label={t("app_store_app_id")} value={app.slug} />
              <SourceRow
                label={t("app_store_loads_from")}
                value={
                  typeof config.meta.url === "string" ? config.meta.url : "—"
                }
              />
              <SourceRow
                label={t("app_store_module_name")}
                value={
                  typeof config.meta.name === "string" ? config.meta.name : "—"
                }
              />
            </dl>
          </Section>

          {!isReadOnly && (
            <Section title={t("app_store_uninstall_section")}>
              <div className="flex flex-col gap-3 rounded-lg border border-red-200 bg-red-50/50 p-4 sm:flex-row sm:items-center sm:justify-between dark:border-red-900/60 dark:bg-red-950/20">
                <p className="text-sm text-muted-foreground">
                  {t("app_store_uninstall_description")}
                </p>
                <Button
                  variant="destructive"
                  size="sm"
                  className="shrink-0"
                  onClick={() => setIsConfirmOpen(true)}
                >
                  <Trash2 />
                  {t("app_store_uninstall")}
                </Button>
              </div>
            </Section>
          )}
        </div>
      </SheetBody>

      <SheetFooter>
        <Button variant="outline" onClick={onClose}>
          {isReadOnly ? t("close") : t("cancel")}
        </Button>
        {!isReadOnly && (
          <Button disabled={!isDirty || isSaving} onClick={handleSave}>
            {isSaving && <Spinner />}
            {t("save_changes")}
          </Button>
        )}
      </SheetFooter>

      <UninstallAppDialog
        app={app}
        open={isConfirmOpen}
        onOpenChange={setIsConfirmOpen}
        onUninstalled={() => {
          onClose();
          onUninstalled?.();
        }}
      />
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      {children}
    </section>
  );
}

function SourceRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="space-y-0.5 px-3 py-2.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-mono text-xs break-all">{value}</dd>
    </div>
  );
}
