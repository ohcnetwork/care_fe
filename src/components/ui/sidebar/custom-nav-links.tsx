import { ExternalLink, Link as LinkIcon } from "lucide-react";
import { isValidElement } from "react";
import { useTranslation } from "react-i18next";

import { useCareApps } from "@/hooks/useCareApps";
import { usePathname } from "@/lib/router/location";

import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { NavLink } from "@/components/ui/sidebar/nav-main";
import { isNavigationActive } from "@/components/ui/sidebar/nav-utils";

import type { PluginNavLink } from "@/pluginTypes";
import {
  type NavScope,
  customNavLinkSchema,
  isExternalUrl,
} from "@/types/nav/customNavLink";

import careConfig from "@careConfig";

function parseLinks(links: PluginNavLink[]) {
  return links.flatMap((link) => {
    const parsed = customNavLinkSchema.safeParse(link);
    if (!parsed.success) {
      if (import.meta.env.DEV) {
        console.warn("Skipping invalid custom nav link:", parsed.error.issues);
      }
      return [];
    }
    // The schema drops `icon`, and an env link's JSON can't hold an element.
    const icon = isValidElement(link?.icon) ? link.icon : undefined;
    return [{ ...parsed.data, icon }];
  });
}

interface CustomNavLinksProps {
  scope: NavScope;
}

export function CustomNavLinks({ scope }: CustomNavLinksProps) {
  const { t } = useTranslation();
  const path = usePathname();
  const careApps = useCareApps();

  const links = parseLinks([
    ...careConfig.customNavLinks,
    ...careApps.flatMap((app) =>
      app.isLoading ? [] : (app.customNavItems ?? []),
    ),
  ]).filter(
    ({ placement }) => placement.includes(scope) || placement.includes("all"),
  );

  if (!links.length) return null;

  return (
    <SidebarMenu>
      {links.map((link) => {
        const name = t(link.name);
        const isExternal = isExternalUrl(link.url);
        const openInNewTab = link.openInNewTab ?? isExternal;
        const isActive = isNavigationActive(path, link.url);

        return (
          <SidebarMenuItem key={`${link.name}:${link.url}`}>
            <SidebarMenuButton asChild tooltip={name} isActive={isActive}>
              <NavLink
                href={link.url}
                // NavLink's aria-label replaces the link's content, so the
                // new-tab hint must be part of the label.
                ariaLabel={
                  openInNewTab ? `${name} (${t("opens_in_new_tab")})` : name
                }
                isActive={isActive}
                target={openInNewTab ? "_blank" : undefined}
                rel={openInNewTab ? "noopener noreferrer" : undefined}
              >
                {link.icon ?? (isExternal ? <ExternalLink /> : <LinkIcon />)}
                <span className="truncate" title={name}>
                  {name}
                </span>
              </NavLink>
            </SidebarMenuButton>
          </SidebarMenuItem>
        );
      })}
    </SidebarMenu>
  );
}
