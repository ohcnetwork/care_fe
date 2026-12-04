import { format } from "date-fns";
import { CalendarDays } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { RelativeDatePicker } from "@/components/ui/relative-date-picker";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { cn } from "@/lib/utils";

/**
 * The onset date in a diagnosis row: CombinedDatePicker's calendar and
 * quick finder, opened from a field trigger like the Selects beside it.
 * A date picked on the calendar closes the picker.
 */
export function OnsetDateField({
  value,
  onChange,
  disabled,
  blockDate,
  dateFormat,
  labelId,
}: {
  value?: Date;
  onChange: (date: Date) => void;
  disabled?: boolean;
  blockDate?: (date: Date) => boolean;
  dateFormat: string;
  /** The field's label; the trigger is named "<label> <date>". */
  labelId?: string;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"absolute" | "relative">("absolute");
  const valueId = `${labelId}-value`;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        appearance="field"
        disabled={disabled}
        aria-labelledby={labelId ? `${labelId} ${valueId}` : undefined}
        className="w-full min-w-0 justify-start font-normal"
      >
        <CalendarDays
          aria-hidden="true"
          className="size-4 shrink-0 text-muted-foreground"
        />
        <span
          id={valueId}
          className={cn("truncate", !value && "text-placeholder-foreground")}
        >
          {value ? format(value, dateFormat) : t("pick_a_date")}
        </span>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Tabs
          value={tab}
          onValueChange={(next) => setTab(next as "absolute" | "relative")}
        >
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="absolute">{t("absolute_date")}</TabsTrigger>
            <TabsTrigger value="relative">{t("quick_finder")}</TabsTrigger>
          </TabsList>
          <TabsContent value="absolute" className="p-0">
            <Calendar
              mode="single"
              selected={value}
              onSelect={(date) => {
                if (!date) return;
                onChange(date);
                setOpen(false);
              }}
              disabled={blockDate}
              captionLayout="dropdown"
              endMonth={new Date(2100, 11, 31)}
            />
          </TabsContent>
          <TabsContent value="relative" className="p-0">
            <RelativeDatePicker
              value={value}
              onDateChange={onChange}
              disabled={blockDate}
            />
          </TabsContent>
        </Tabs>
      </PopoverContent>
    </Popover>
  );
}
