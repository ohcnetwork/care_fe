import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { FacilitySidebarIcon } from "@/components/ui/sidebar/facility/facility-sidebar-icon";
import { NavigationLink } from "@/components/ui/sidebar/nav-main";
import {
  isNavigationActive,
  normalizeNavigationPath,
} from "@/components/ui/sidebar/nav-utils";
import { usePatientLinks } from "@/components/ui/sidebar/patient-nav";

import { HrefLink } from "@/lib/router/HrefLink";
import { usePathname } from "@/lib/router/location";

function usePatientTabs(): NavigationLink[] {
  const { t } = useTranslation();
  const links = usePatientLinks();
  if (links.length === 0) return [];
  return [
    ...links.filter((link) => link.id !== "patient.nearby_facilities"),
    {
      id: "patient.profile",
      name: t("profile"),
      url: "/patient/profile",
      icon: <FacilitySidebarIcon name="users" />,
    },
  ];
}

export function usePatientTabsVisible() {
  const links = usePatientTabs();
  const path = normalizeNavigationPath(usePathname() ?? "");
  return links.some((link) => normalizeNavigationPath(link.url) === path);
}

export function PatientBottomNav() {
  const { t } = useTranslation();
  const links = usePatientTabs();
  const path = usePathname();
  const visible = usePatientTabsVisible();

  if (!visible) return null;

  return (
    <nav
      aria-label={t("patient_care")}
      className="fixed inset-x-0 bottom-0 z-20 border-t border-gray-200 bg-background pb-[env(safe-area-inset-bottom)] shadow-[0_-1px_2px_0_rgb(0_0_0/0.05)] md:hidden"
    >
      <ul className="grid auto-cols-fr grid-flow-col">
        {links.map((link) => {
          const active = isNavigationActive(path, link.url);
          return (
            <li key={link.id}>
              <HrefLink
                href={link.url}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex h-16 flex-col items-center justify-center gap-1 text-[11px] leading-[14px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset [&_svg]:size-5! [&_svg]:text-inherit",
                  active
                    ? "font-bold text-primary-700 dark:text-primary-300"
                    : "text-muted-foreground",
                )}
              >
                {link.icon}
                <span className="max-w-full truncate px-1">{link.name}</span>
              </HrefLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
