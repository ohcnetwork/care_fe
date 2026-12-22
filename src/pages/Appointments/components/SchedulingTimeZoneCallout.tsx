import { GlobeIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

import Callout from "@/CAREUI/display/Callout";

import { getSchedulingTimeZoneLabel } from "@/pages/Appointments/schedulingTimeZone";

export function SchedulingTimeZoneCallout() {
  const { t } = useTranslation();
  const timeZoneLabel = getSchedulingTimeZoneLabel();

  if (!timeZoneLabel) {
    return null;
  }

  return (
    <Callout
      variant="warning"
      className="[&_[data-slot=alert-description]]:text-pretty"
      badge={
        <>
          <GlobeIcon className="size-4 shrink-0" aria-hidden />
          <span className="sr-only">{t("info")}</span>
        </>
      }
    >
      {t("appointment_times_in_timezone", { timezone: timeZoneLabel })}
    </Callout>
  );
}
