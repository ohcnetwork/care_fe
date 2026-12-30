import { useAtom } from "jotai";
import { ChevronRight } from "lucide-react";
import {
  ComponentProps,
  Fragment,
  ReactNode,
  useEffect,
  useState,
} from "react";

import { navExpansionAtom } from "@/atoms/navExpansionAtom";
import { useCareApps } from "@/hooks/useCareApps";
import { HrefLink } from "@/lib/router/HrefLink";
import { usePathname } from "@/lib/router/location";
import { cn } from "@/lib/utils";

import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  useSidebar,
} from "@/components/ui/sidebar";
import {
  isNavigationActive,
  normalizeNavigationPath,
} from "@/components/ui/sidebar/nav-utils";

import { Avatar } from "@/components/Common/Avatar";
import { SidebarNavButton } from "@/components/Common/SidebarNavButton";

const hasActiveChild = (link: NavigationLink, path: string | null) =>
  !!link.children?.some(
    (child) =>
      child.visibility !== false && isNavigationActive(path, child.url),
  );

export interface NavigationLink {
  /**
   * Stable, untranslated key (e.g. `facility.billing`). Plugins hide links by
   * id through the manifest's `hiddenNavItems`.
   */
  id: string;
  /** Start a section before this item; null starts an unlabeled section. */
  section?: string | null;
  header?: string;
  headerIcon?: ReactNode;
  name: string;
  url: string;
  icon?: ReactNode;
  visibility?: boolean;
  children?: NavigationLink[];
  /** Replaces the default menu item; section and visibility still apply. */
  element?: ReactNode;
}

interface NavLinkProps extends ComponentProps<typeof HrefLink> {
  href: string;
  ariaLabel: string;
  isActive: boolean;
  children: ReactNode;
}

export function NavLink({
  href,
  ariaLabel,
  isActive,
  className,
  onClick,
  children,
  ...props
}: NavLinkProps) {
  const { isMobile, setOpenMobile } = useSidebar();

  return (
    <HrefLink
      {...props}
      href={href}
      aria-label={ariaLabel}
      aria-current={isActive ? "page" : undefined}
      data-active={isActive}
      className={className}
      onClick={(event) => {
        // Preserve native open-in-new-tab/window behavior.
        if (
          event.defaultPrevented ||
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        ) {
          return;
        }

        onClick?.(event);
        if (event.defaultPrevented) return;

        const current = window.location;
        const isSelected = /[?#]/.test(href)
          ? href === `${current.pathname}${current.search}${current.hash}`
          : normalizeNavigationPath(href) ===
            normalizeNavigationPath(current.pathname);

        if (isSelected) {
          event.preventDefault();
          if (isMobile) setOpenMobile(false);
        }
      }}
    >
      {children}
    </HrefLink>
  );
}

interface NavMainProps {
  links: NavigationLink[];
  label?: string;
}

interface NavigationSection {
  label?: string | null;
  links: NavigationLink[];
}

function groupNavigationLinks(links: NavigationLink[], label?: string) {
  const sections: NavigationSection[] = [];
  let currentSection: NavigationSection = { label, links: [] };

  for (const link of links) {
    if (link.section !== undefined) {
      if (currentSection.links.length) sections.push(currentSection);
      currentSection = { label: link.section, links: [] };
    }

    if (
      link.visibility !== false &&
      (!link.children ||
        link.children.some((child) => child.visibility !== false))
    ) {
      currentSection.links.push(link);
    }
  }

  if (currentSection.links.length) sections.push(currentSection);
  return sections;
}

/** Marks links whose id a plugin listed in `hiddenNavItems` as not visible. */
function hideNavigationLinks(
  links: NavigationLink[],
  hiddenIds: Set<string>,
): NavigationLink[] {
  return links.map((link) => ({
    ...link,
    visibility: hiddenIds.has(link.id) ? false : link.visibility,
    children: link.children && hideNavigationLinks(link.children, hiddenIds),
  }));
}

export function NavMain({ links, label }: NavMainProps) {
  const { state, isMobile } = useSidebar();
  const isCollapsed = state === "collapsed" && !isMobile;
  const path = usePathname();
  const careApps = useCareApps();
  const hiddenIds = new Set(
    careApps.flatMap((app) =>
      app.isLoading ? [] : (app.hiddenNavItems ?? []),
    ),
  );
  const sections = groupNavigationLinks(
    hiddenIds.size ? hideNavigationLinks(links, hiddenIds) : links,
    label,
  );

  return (
    <>
      {sections.map((section, index) => (
        <Fragment key={section.links[0].url}>
          {index > 0 && (
            <Separator
              variant="inset"
              className="mx-3 data-horizontal:w-auto group-data-[collapsible=icon]:mx-2"
            />
          )}
          <SidebarGroup className={index > 0 ? "pt-0" : undefined}>
            {section.label && (
              <SidebarGroupLabel className="text-[10px] font-semibold tracking-wider uppercase">
                {section.label}
              </SidebarGroupLabel>
            )}
            <SidebarMenu>
              {section.links.map((link) =>
                link.element ? (
                  <Fragment key={link.name}>{link.element}</Fragment>
                ) : link.children ? (
                  isCollapsed ? (
                    <SidebarMenuItem key={link.name}>
                      <PopoverMenu link={link} path={path} />
                    </SidebarMenuItem>
                  ) : (
                    <CollapsibleNavItem
                      key={link.name}
                      link={link}
                      path={path}
                    />
                  )
                ) : (
                  <SidebarMenuItem key={link.name}>
                    <SidebarNavButton
                      asChild
                      tooltip={link.name}
                      isActive={isNavigationActive(path, link.url)}
                    >
                      <NavLink
                        href={link.url}
                        ariaLabel={link.name}
                        isActive={isNavigationActive(path, link.url)}
                      >
                        {link.icon ?? (
                          <Avatar
                            name={link.name}
                            className="size-6 -m-1 rounded-sm"
                          />
                        )}
                        <span
                          className="group-data-[collapsible=icon]:hidden"
                          title={link.name}
                        >
                          {link.name}
                        </span>
                      </NavLink>
                    </SidebarNavButton>
                  </SidebarMenuItem>
                ),
              )}
            </SidebarMenu>
          </SidebarGroup>
        </Fragment>
      ))}
    </>
  );
}

interface NavGroupProps {
  link: NavigationLink;
  path: string | null;
}

function CollapsibleNavItem({ link, path }: NavGroupProps) {
  const childActive = hasActiveChild(link, path);
  const [storedState, handleOpenChange] = useAtom(navExpansionAtom(link.name));
  const isOpen = storedState ?? childActive;

  useEffect(() => {
    if (childActive) handleOpenChange(true);
  }, [path, childActive, handleOpenChange]);

  return (
    <Collapsible
      asChild
      open={isOpen}
      onOpenChange={handleOpenChange}
      className="group/collapsible"
    >
      <SidebarMenuItem>
        <CollapsibleTrigger asChild>
          <SidebarNavButton
            aria-label={link.name}
            tooltip={link.name}
            isActive={childActive && !isOpen}
            data-icon-active={childActive || undefined}
            className={cn(
              "cursor-pointer",
              childActive && isOpen && "font-medium text-primary",
            )}
          >
            {link.icon ?? (
              <Avatar name={link.name} className="size-6 -m-1 rounded-sm" />
            )}
            <span className="truncate" title={link.name}>
              {link.name}
            </span>
            <ChevronRight className="ml-auto transition-transform duration-200 group-data-open/collapsible:rotate-90 motion-reduce:transition-none" />
          </SidebarNavButton>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <SidebarMenuSub>
            {link.children
              ?.filter((child) => child.visibility !== false)
              .map((subItem) => (
                <SidebarMenuSubItem key={subItem.name}>
                  <NavGroupHeading item={subItem} />
                  <SidebarMenuSubButton
                    asChild
                    isActive={isNavigationActive(path, subItem.url)}
                  >
                    <NavLink
                      href={subItem.url}
                      ariaLabel={subItem.name}
                      isActive={isNavigationActive(path, subItem.url)}
                      className="w-full"
                    >
                      <span className="truncate" title={subItem.name}>
                        {subItem.name}
                      </span>
                    </NavLink>
                  </SidebarMenuSubButton>
                </SidebarMenuSubItem>
              ))}
          </SidebarMenuSub>
        </CollapsibleContent>
      </SidebarMenuItem>
    </Collapsible>
  );
}

function NavGroupHeading({ item }: { item: NavigationLink }) {
  if (!item.header) return null;
  return (
    <div className="mt-2 flex min-h-8 items-center gap-2 px-2">
      {item.headerIcon}
      <span className="text-sidebar-foreground/70 text-[10px] font-semibold tracking-wider uppercase">
        {item.header}
      </span>
    </div>
  );
}

function PopoverMenu({ link, path }: NavGroupProps) {
  const [open, setOpen] = useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <SidebarNavButton
          aria-label={link.name}
          tooltip={link.name}
          isActive={hasActiveChild(link, path)}
          className="cursor-pointer"
        >
          {link.icon ?? (
            <Avatar name={link.name} className="size-6 -m-1 rounded-sm" />
          )}
        </SidebarNavButton>
      </PopoverTrigger>
      <PopoverContent
        side="right"
        align="start"
        className="w-60 max-h-(--available-height) overflow-y-auto p-1"
        aria-label={link.name}
      >
        <SidebarMenu>
          {link.children
            ?.filter((item) => item.visibility !== false)
            .map((subItem) => (
              <SidebarMenuItem key={subItem.name}>
                <NavGroupHeading item={subItem} />
                <SidebarNavButton
                  asChild
                  isActive={isNavigationActive(path, subItem.url)}
                >
                  <NavLink
                    href={subItem.url}
                    ariaLabel={subItem.name}
                    isActive={isNavigationActive(path, subItem.url)}
                    onClick={() => setOpen(false)}
                  >
                    <span className="truncate" title={subItem.name}>
                      {subItem.name}
                    </span>
                  </NavLink>
                </SidebarNavButton>
              </SidebarMenuItem>
            ))}
        </SidebarMenu>
      </PopoverContent>
    </Popover>
  );
}
