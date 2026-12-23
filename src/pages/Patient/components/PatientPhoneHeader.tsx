import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { PatientSwitcher } from "@/components/ui/sidebar/patient-switcher";

export function PatientPhoneHeader() {
  const { t } = useTranslation();
  return (
    <header className="sticky top-0 z-10 flex h-14 shrink-0 items-center justify-between gap-3 border-b bg-background/95 px-4 backdrop-blur md:hidden">
      <Link
        to="/patient/home"
        aria-label={t("home")}
        className="rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <img
          src="/images/care_logo_on_light.svg"
          alt={t("care")}
          className="h-7 w-auto dark:hidden"
        />
        <img
          src="/images/care_logo_on_dark.svg"
          alt={t("care")}
          className="hidden h-7 w-auto dark:block"
        />
      </Link>
      <PatientSwitcher compact className="min-w-0" />
    </header>
  );
}
