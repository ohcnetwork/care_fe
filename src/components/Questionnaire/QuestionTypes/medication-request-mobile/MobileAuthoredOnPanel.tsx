import { cn } from "@/lib/utils";
import { isSameDay, isSameYear, startOfDay } from "date-fns";
import { CalendarDays, ChevronRight } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { DrawerTitle } from "@/components/ui/drawer";
import { drawerList } from "@/components/ui/popover-list-styles";
import { Separator } from "@/components/ui/separator";

import {
  authoredOnDay,
  authoredOnPresets,
} from "@/components/Questionnaire/QuestionTypes/authoredOn";
import { OnsetDatePanel } from "@/components/Questionnaire/QuestionTypes/diagnosis/OnsetDatePanel";

import { MobileDrawerHeader } from "./MobileDrawerHeader";
import { MobileOptionList } from "./MobileOptionList";

const CURRENT = "current";

/**
 * The day a prescription was written, as the onset is picked on mobile: the
 * few days it is likely to be (today, or an order entered late), each date
 * shown beside it, and "Other date" for a calendar in the same drawer.
 */
export function MobileAuthoredOnPanel({
  description,
  value,
  onPick,
  onClose,
}: {
  description: string;
  /** The order's authored_on, an ISO date-time. */
  value?: string;
  /** The new authored_on: the picked day at the order's time of day. */
  onPick: (authoredOn: string) => void;
  /** Leaves the drawer without a new date. */
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const [view, setView] = useState<"picks" | "calendar">("picks");
  const today = startOfDay(new Date());
  const current = value ? new Date(value) : undefined;
  const pick = (day: Date) => onPick(authoredOnDay(day, value).toISOString());

  if (view === "calendar") {
    return (
      <>
        <DrawerTitle className="sr-only">{t("authored_on")}</DrawerTitle>
        <OnsetDatePanel
          title={t("authored_on")}
          value={current}
          maxDate={today}
          onBack={() => setView("picks")}
          onClose={onClose}
          onApply={pick}
        />
      </>
    );
  }

  const shortDate = (date: Date) =>
    new Intl.DateTimeFormat(i18n.language, {
      day: "numeric",
      month: "short",
      year: isSameYear(date, today) ? undefined : "numeric",
    }).format(date);
  const presets = authoredOnPresets(t, i18n.language).map((preset, at) => ({
    value: String(at),
    label: preset.label,
    date: startOfDay(preset.date(today)),
  }));
  const picked = current
    ? presets.find((preset) => isSameDay(preset.date, current))
    : undefined;
  // A date that isn't a quick pick stays listed, so it shows as chosen.
  const options = [
    ...(current && !picked
      ? [
          {
            value: CURRENT,
            label: t("authored_on_current"),
            meaning: shortDate(current),
          },
        ]
      : []),
    ...presets.map((preset) => ({
      value: preset.value,
      label: preset.label,
      meaning: shortDate(preset.date),
    })),
  ];

  return (
    <>
      <MobileDrawerHeader title={t("authored_on")} description={description} />
      <div
        className={cn(
          drawerList,
          "mx-auto w-full max-w-lg overflow-y-auto pb-4",
        )}
      >
        <MobileOptionList
          label={t("authored_on")}
          value={picked?.value ?? (current ? CURRENT : undefined)}
          options={options}
          onSelect={(next) => {
            if (next === CURRENT) {
              if (current) pick(current);
              return;
            }
            const preset = presets.find((entry) => entry.value === next);
            if (preset) pick(preset.date);
          }}
        />
        <Separator className="-mx-2 my-1.5 w-auto" />
        <Button
          type="button"
          variant="ghost"
          className="h-12 w-full justify-start gap-3 px-2 text-base font-semibold"
          onClick={() => setView("calendar")}
        >
          <CalendarDays aria-hidden="true" className="size-5" />
          {t("other_date")}
          <ChevronRight
            aria-hidden="true"
            className="text-muted-foreground ms-auto size-5"
          />
        </Button>
      </div>
    </>
  );
}
