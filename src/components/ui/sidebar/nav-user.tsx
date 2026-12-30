import careConfig from "@careConfig";
import { Link } from "@tanstack/react-router";
import {
  BadgeCheck,
  ChevronsUpDown,
  Globe,
  LogOut,
  RefreshCw,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  SidebarMenu,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { useAppSidebar } from "@/components/ui/sidebar/app-sidebar-provider";
import { NavigationLink } from "@/components/ui/sidebar/nav-main";

import { SidebarUserAvatar } from "@/components/ui/sidebar/sidebar-user-avatar";

import { SidebarNavButton } from "@/components/Common/SidebarNavButton";

import { useAppVersion } from "@/hooks/useAppVersion";
import useAuthUser, { useAuthContext } from "@/hooks/useAuthUser";
import { useCareApps } from "@/hooks/useCareApps";
import { usePatientSignOut } from "@/hooks/usePatientSignOut";
import { usePatientContext } from "@/hooks/usePatientUser";

import { formatName, keysOf } from "@/Utils/utils";
import { LANGUAGES } from "@/i18n";
import { HrefLink } from "@/lib/router/HrefLink";

const availableLocales = keysOf(LANGUAGES).filter((locale) =>
  careConfig.availableLocales?.includes(locale),
);

export function FacilityNavUser({
  selectedFacilityId,
}: {
  selectedFacilityId: string | undefined;
}) {
  const { t } = useTranslation();
  const user = useAuthUser();
  const { isMobile, open } = useSidebar();
  const { handleMenuOpenChange } = useAppSidebar();
  const { signOut } = useAuthContext();
  const careApps = useCareApps();
  const { pendingUpdate, updateApp } = useAppVersion();
  const pluginNavItems = careApps.flatMap((c) =>
    !c.isLoading && c.userNavItems ? c.userNavItems : [],
  ) as NavigationLink[];

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu onOpenChange={handleMenuOpenChange}>
          <DropdownMenuTrigger asChild>
            <SidebarNavButton
              size="lg"
              className="bg-strong-background/50 border pl-2 border-strong-border data-popup-open:bg-sidebar-accent data-popup-open:text-sidebar-accent-foreground"
              tooltip={formatName(user)}
              aria-label={formatName(user)}
            >
              <SidebarUserAvatar
                name={formatName(user, true)}
                imageUrl={user.profile_picture_url}
              />
              {(open || isMobile) && (
                <>
                  <div className="grid min-w-0 flex-1 gap-0.5 text-left text-sm leading-tight">
                    <span className="truncate font-medium">
                      {formatName(user)}
                    </span>
                    <span className="truncate text-xs text-muted-foreground">
                      {user.username}
                    </span>
                  </div>
                  <ChevronsUpDown className="ml-auto size-4 opacity-60" />
                </>
              )}
            </SidebarNavButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="w-(--anchor-width) min-w-56 rounded-lg"
            side={isMobile ? "top" : "right"}
            align="end"
            sideOffset={4}
          >
            <DropdownMenuLabel className="p-0 font-normal">
              <div className="flex items-center gap-2 px-1 py-1.5 text-left text-sm">
                <SidebarUserAvatar
                  name={formatName(user, true)}
                  imageUrl={user.profile_picture_url}
                />
                <div className="grid min-w-0 flex-1 gap-0.5 text-left text-sm leading-tight">
                  <span className="truncate font-medium">
                    {formatName(user)}
                  </span>
                  <span className="truncate text-xs text-muted-foreground">
                    {user.username}
                  </span>
                </div>
              </div>
            </DropdownMenuLabel>
            {pendingUpdate && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={updateApp}>
                  <RefreshCw />
                  {t("update_available")}
                </DropdownMenuItem>
              </>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem asChild>
                <HrefLink
                  href={
                    selectedFacilityId
                      ? `/facility/${selectedFacilityId}/users/${user.username}`
                      : `/users/${user.username}`
                  }
                >
                  <BadgeCheck />
                  {t("profile")}
                </HrefLink>
              </DropdownMenuItem>
              {selectedFacilityId &&
                pluginNavItems.map((item) => (
                  <DropdownMenuItem key={item.name} asChild>
                    <HrefLink
                      href={`/facility/${selectedFacilityId}/users/${user.username}/${item.url}`}
                    >
                      {item.icon}
                      {t(item.name)}
                    </HrefLink>
                  </DropdownMenuItem>
                ))}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={signOut}>
              <LogOut />
              {t("logout")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

export function PatientNavUser() {
  const { t, i18n } = useTranslation();
  const { isMobile, open } = useSidebar();
  const { handleMenuOpenChange } = useAppSidebar();
  const signOut = usePatientSignOut();
  const patientUserContext = usePatientContext();

  const patient = patientUserContext?.selectedPatient;
  const phoneNumber = patientUserContext?.tokenData.phoneNumber;

  const currentLocale =
    availableLocales.find(
      (locale) =>
        i18n.language === locale || i18n.language.startsWith(`${locale}-`),
    ) ?? availableLocales[0];

  const changeLanguage = (locale: string) => {
    i18n.changeLanguage(locale);
    localStorage.setItem("i18nextLng", locale);
    document.documentElement.setAttribute("lang", locale);
  };

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu onOpenChange={handleMenuOpenChange}>
          <DropdownMenuTrigger asChild>
            <SidebarNavButton
              size="lg"
              className="bg-strong-background/60 shadow-sm data-popup-open:bg-sidebar-accent data-popup-open:text-sidebar-accent-foreground"
              tooltip={patient?.name || phoneNumber}
              aria-label={patient?.name || phoneNumber}
            >
              {(open || isMobile) && (
                <>
                  <SidebarUserAvatar name={patient?.name || phoneNumber} />
                  <div className="grid min-w-0 flex-1 gap-0.5 text-left text-sm leading-tight">
                    <span className="truncate font-medium">
                      {patient?.name || phoneNumber}
                    </span>
                    {patient && (
                      <span className="truncate text-xs text-muted-foreground">
                        {phoneNumber}
                      </span>
                    )}
                  </div>
                  <ChevronsUpDown className="ml-auto size-4 opacity-60" />
                </>
              )}
              {!open && !isMobile && (
                <div className="flex flex-row items-center">
                  <SidebarUserAvatar name={patient?.name || phoneNumber} />
                </div>
              )}
            </SidebarNavButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="w-(--anchor-width) min-w-56 rounded-lg"
            side={isMobile ? "top" : "right"}
            align="end"
            sideOffset={4}
          >
            <DropdownMenuLabel className="p-0 font-normal">
              <div className="flex items-center gap-2 px-1 py-1.5 text-left text-sm">
                <SidebarUserAvatar name={patient?.name || phoneNumber} />
                <div className="grid min-w-0 flex-1 gap-0.5 text-left text-sm leading-tight">
                  <span className="truncate font-medium">
                    {patient?.name || phoneNumber}
                  </span>
                  {patient && (
                    <span className="truncate text-xs text-muted-foreground">
                      {phoneNumber}
                    </span>
                  )}
                </div>
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link to="/patient/profile">
                <BadgeCheck />
                {t("profile")}
              </Link>
            </DropdownMenuItem>
            {availableLocales.length > 1 && (
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  <Globe />
                  {t("language")}
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  <DropdownMenuRadioGroup
                    value={currentLocale}
                    onValueChange={changeLanguage}
                  >
                    {availableLocales.map((locale) => (
                      <DropdownMenuRadioItem
                        key={locale}
                        value={locale}
                        lang={locale}
                      >
                        {LANGUAGES[locale]}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={signOut}>
              <LogOut />
              {t("logout")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
