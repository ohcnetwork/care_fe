import type { TFunction } from "i18next";
import {
  AlertTriangle,
  AppWindow,
  Building2,
  EyeOff,
  FileStack,
  LayoutDashboard,
  ListChecks,
  type LucideIcon,
  MonitorSmartphone,
  Navigation,
  PanelsTopLeft,
  Puzzle,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import { Skeleton } from "@/components/ui/skeleton";

import { InstalledApp } from "@/pages/Apps/useAppStore";
import { PluginManifestWithMeta } from "@/pluginTypes";
import { humanize } from "@/Utils/appStore";

interface Capability {
  icon: LucideIcon;
  title: string;
  items: string[];
}

const keys = (record?: object) => Object.keys(record ?? {});

function describeManifest(
  manifest: PluginManifestWithMeta,
  t: TFunction,
): Capability[] {
  const navLinks = [
    ...(manifest.navItems ?? []),
    ...(manifest.adminNavItems ?? []),
    ...(manifest.userNavItems ?? []),
    ...(manifest.billingNavItems ?? []),
    ...(manifest.customNavItems ?? []),
    ...(manifest.facilitySettingsNavItems ?? []),
  ].map((link) => link.name);
  const extensions = [
    ...keys(manifest.components),
    ...(manifest.overrides ?? []).map((override) => override.component),
  ].map(humanize);
  const pageCount = keys(manifest.routes).length;

  const capabilities: Capability[] = [
    {
      icon: ListChecks,
      title: t("app_store_adds_question_groups"),
      items: (manifest.registeredQuestionGroups ?? []).map(
        (group) => group.label,
      ),
    },
    {
      icon: PanelsTopLeft,
      title: t("app_store_adds_encounter_tabs"),
      items: keys(manifest.encounterTabs).map(humanize),
    },
    {
      icon: LayoutDashboard,
      title: t("app_store_adds_encounter_widgets"),
      items: keys(manifest.encounterWidgets).map(humanize),
    },
    {
      icon: FileStack,
      title: t("app_store_adds_file_tabs"),
      items: keys(manifest.encounterFileTabs).map(humanize),
    },
    {
      icon: Building2,
      title: t("app_store_adds_organization_tabs"),
      items: (manifest.organizationTabs ?? []).map((tab) => tab.name),
    },
    {
      icon: Navigation,
      title: t("app_store_adds_sidebar_links"),
      items: navLinks,
    },
    {
      icon: AppWindow,
      title: t("app_store_adds_pages"),
      items: pageCount ? [t("app_store_page_count", { count: pageCount })] : [],
    },
    {
      icon: MonitorSmartphone,
      title: t("app_store_adds_devices"),
      items: (manifest.devices ?? []).map((device) => humanize(device.type)),
    },
    {
      icon: Puzzle,
      title: t("app_store_adds_extensions"),
      items: extensions,
    },
    {
      icon: EyeOff,
      title: t("app_store_hides_sidebar_links"),
      items: [...(manifest.hiddenNavItems ?? [])],
    },
  ];
  return capabilities.filter((capability) => capability.items.length > 0);
}

/** What an installed app adds to CARE, read from its loaded manifest. */
export function AppCapabilities({ app }: { app: InstalledApp }) {
  const { t } = useTranslation();

  return (
    <section aria-labelledby="app-capabilities" className="space-y-3">
      <h2 id="app-capabilities" className="text-base font-semibold">
        {t("app_store_what_it_adds")}
      </h2>
      <CapabilityList app={app} />
    </section>
  );
}

function CapabilityList({ app }: { app: InstalledApp }) {
  const { t } = useTranslation();

  if (app.status === "starting") {
    return (
      <div className="space-y-2" aria-hidden>
        <Skeleton className="h-12 rounded-lg" />
        <Skeleton className="h-12 rounded-lg" />
      </div>
    );
  }
  if (!app.manifest) {
    return (
      <p className="flex items-start gap-2 rounded-lg border border-orange-200 bg-orange-50 p-3 text-sm text-orange-900 dark:border-orange-900/60 dark:bg-orange-950/30 dark:text-orange-200">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" />
        {t("app_store_capabilities_failed")}
      </p>
    );
  }

  const capabilities = describeManifest(app.manifest, t);
  if (capabilities.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {t("app_store_capabilities_none")}
      </p>
    );
  }

  return (
    <ul className="divide-y divide-border rounded-xl border border-border bg-card">
      {capabilities.map(({ icon: Icon, title, items }) => (
        <li key={title} className="flex items-start gap-3 p-3">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary-100 text-primary-800 dark:bg-primary-400/15 dark:text-primary-300">
            <Icon className="size-4" />
          </span>
          <div className="min-w-0 space-y-0.5">
            <p className="text-sm font-medium">{title}</p>
            <p className="text-xs text-muted-foreground wrap-break-word">
              {items.join(", ")}
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}
