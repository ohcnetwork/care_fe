import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { House, LogIn, LogOut, UserRound } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import { useAuthContext } from "@/hooks/useAuthUser";
import useBreakpoints from "@/hooks/useBreakpoints";
import { usePatientSignOut } from "@/hooks/usePatientSignOut";
import { useSelectedPatientId } from "@/hooks/useSelectedPatientId";

import { SidebarUserAvatar } from "@/components/ui/sidebar/sidebar-user-avatar";

import { LocalStorageKeys } from "@/common/constants";

import { ButtonHrefLink } from "@/components/Common/ButtonHrefLink";
import { PeopleList } from "@/pages/Patient/components/PeopleList";
import publicPatientApi from "@/types/emr/patient/publicPatientApi";
import { isPatientTokenActive } from "@/Utils/patientToken";
import query from "@/Utils/request/query";

export const LoginHeader = () => {
  const { t } = useTranslation();
  const signOut = usePatientSignOut();
  const { patientToken: tokenData } = useAuthContext();
  const isSignedIn = isPatientTokenActive(tokenData);

  const { data: patients } = useQuery({
    queryKey: ["patients", tokenData],
    queryFn: query(publicPatientApi.list, {
      headers: { Authorization: `Bearer ${tokenData?.token}` },
      // An expired token must not send a public page to "session expired".
      silent: true,
    }),
    enabled: isSignedIn,
    retry: false,
  });
  const patientList = patients?.results ?? [];
  const [selectedId, setSelectedId] = useSelectedPatientId();
  const selected =
    patientList.find((patient) => patient.id === selectedId) ?? patientList[0];
  const isDesktop = useBreakpoints({ default: false, md: true });
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);

  const trigger = !selected ? (
    <Button variant="outline" size="sm" aria-label={t("account")}>
      <UserRound />
    </Button>
  ) : isDesktop ? (
    <Button
      variant="outline"
      aria-label={selected.name}
      className="h-10 max-w-56 gap-2 rounded-xl pr-3 pl-1"
    >
      <SidebarUserAvatar name={selected.name} />
      <span className="truncate">{selected.name.split(" ")[0]}</span>
    </Button>
  ) : (
    <Button
      variant="ghost"
      size="icon"
      aria-label={selected.name}
      className="size-10 rounded-xl p-1"
    >
      <SidebarUserAvatar name={selected.name} />
    </Button>
  );

  if (isSignedIn && tokenData && !isDesktop) {
    const closeDrawer = () => setIsDrawerOpen(false);
    return (
      <header className="w-full">
        <div className="flex items-center justify-end">
          <Drawer open={isDrawerOpen} onOpenChange={setIsDrawerOpen}>
            <DrawerTrigger asChild>{trigger}</DrawerTrigger>
            <DrawerContent height="fixed" aria-describedby={undefined}>
              <DrawerHeader
                showCloseButton
                className="border-b py-2 shadow-2xs"
              >
                <DrawerTitle className="pl-2 text-lg font-semibold">
                  {t("account")}
                </DrawerTitle>
                <p className="pl-2 text-sm tabular-nums text-muted-foreground">
                  {tokenData.phoneNumber}
                </p>
              </DrawerHeader>
              <div className="min-h-0 space-y-2 overflow-y-auto px-2 pt-2 pb-4">
                {patientList.length > 0 && (
                  <PeopleList
                    patients={patientList}
                    selectedId={selected?.id}
                    onSelect={(patient) => {
                      setSelectedId(patient.id);
                      closeDrawer();
                    }}
                  />
                )}
                <div className="border-t pt-2">
                  <Button
                    asChild
                    variant="ghost"
                    className="w-full justify-start"
                    onClick={closeDrawer}
                  >
                    <Link to="/patient/home">
                      <House />
                      {t("home")}
                    </Link>
                  </Button>
                  <Button
                    asChild
                    variant="ghost"
                    className="w-full justify-start"
                    onClick={closeDrawer}
                  >
                    <Link to="/patient/profile">
                      <UserRound />
                      {t("profile")}
                    </Link>
                  </Button>
                  <Button
                    variant="ghost"
                    className="w-full justify-start text-destructive hover:text-destructive"
                    onClick={() => {
                      closeDrawer();
                      void signOut();
                    }}
                  >
                    <LogOut />
                    {t("sign_out")}
                  </Button>
                </div>
              </div>
            </DrawerContent>
          </Drawer>
        </div>
      </header>
    );
  }

  if (isSignedIn && tokenData) {
    return (
      <header className="w-full">
        <div className="flex items-center justify-end">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-48">
              {patientList.length > 1 ? (
                <>
                  <DropdownMenuLabel className="font-normal">
                    <span className="block text-xs text-muted-foreground">
                      {t("switch_patient")}
                    </span>
                    <span className="block tabular-nums text-muted-foreground">
                      {tokenData.phoneNumber}
                    </span>
                  </DropdownMenuLabel>
                  <DropdownMenuRadioGroup
                    value={selected?.id}
                    onValueChange={setSelectedId}
                  >
                    {patientList.map((patient) => (
                      <DropdownMenuRadioItem
                        key={patient.id}
                        value={patient.id}
                      >
                        {patient.name}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </>
              ) : (
                <DropdownMenuLabel className="space-y-0.5 font-normal">
                  {selected && (
                    <span className="block font-medium text-foreground">
                      {selected.name}
                    </span>
                  )}
                  <span className="block tabular-nums text-muted-foreground">
                    {tokenData.phoneNumber}
                  </span>
                </DropdownMenuLabel>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild>
                <Link to="/patient/home">
                  <House />
                  {t("home")}
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link to="/patient/profile">
                  <UserRound />
                  {t("profile")}
                </Link>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onClick={signOut}>
                <LogOut />
                {t("sign_out")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>
    );
  }

  return (
    <header className="w-full">
      <div className="flex items-center justify-end">
        <ButtonHrefLink
          variant="outline"
          size="sm"
          href={`/login?mode=${
            localStorage.getItem(LocalStorageKeys.loginPreference) ?? "patient"
          }`}
        >
          <LogIn />
          {t("sign_in")}
        </ButtonHrefLink>
      </div>
    </header>
  );
};
