import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { House, LogIn, LogOut, UserRound } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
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
  const [selectedId] = useSelectedPatientId();
  const selected =
    patientList.find((patient) => patient.id === selectedId) ?? patientList[0];
  const isDesktop = useBreakpoints({ default: false, md: true });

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

  if (isSignedIn && tokenData) {
    return (
      <header className="w-full">
        <div className="flex items-center justify-end">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-w-64 min-w-48">
              <DropdownMenuLabel className="space-y-0.5 font-normal">
                {selected && (
                  <span className="block font-medium wrap-break-word text-foreground">
                    {selected.name}
                  </span>
                )}
                <span className="block tabular-nums text-muted-foreground">
                  {tokenData.phoneNumber}
                </span>
              </DropdownMenuLabel>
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
