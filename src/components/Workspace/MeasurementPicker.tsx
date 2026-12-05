import { ArrowLeft, Plus, Search } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

import ValueSetSearchContent from "@/components/Questionnaire/ValueSetSearchContent";

import type { Code } from "@/types/base/code/code";

export interface MeasurementPreset {
  key: string;
  label: string;
  /** The chart set it comes from, as a heading. */
  group: string;
}

interface MeasurementPickerProps {
  /** The button text, such as "Add a chart". */
  label: string;
  /** Ready-made measurements from the observation charts, listed first. */
  presets: MeasurementPreset[];
  onPreset: (key: string) => void;
  /** Any measurement, found in the observation value set. */
  onCode: (code: Code) => void;
  disabled?: boolean;
}

/**
 * Adds a measurement: one of the observation charts' ready-made ones (with
 * their units and ranges), or any observation code, for charts that the
 * observation charts do not have. What is typed carries over between them.
 */
export function MeasurementPicker({
  label,
  presets,
  onPreset,
  onCode,
  disabled = false,
}: MeasurementPickerProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [searchAll, setSearchAll] = useState(false);
  const [search, setSearch] = useState("");
  const groups = [...new Set(presets.map((preset) => preset.group))];

  const close = () => {
    setOpen(false);
    setSearchAll(false);
    setSearch("");
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => (next ? setOpen(true) : close())}
      modal
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          className="w-full justify-start"
        >
          <Plus aria-hidden="true" />
          {label}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-(--anchor-width) min-w-80 overflow-clip p-0"
      >
        {searchAll ? (
          // Sized like the list of charts, so it opens below the button in a
          // narrow settings sheet: a shorter list, and the results without
          // the starred column beside them.
          <div className="[&_[data-slot=command-list]]:max-h-64 [&_[data-testid=valueset-search-results]]:min-h-0 [&_[data-testid=valueset-starred]]:hidden">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setSearchAll(false)}
              className="m-1"
            >
              <ArrowLeft aria-hidden="true" />
              {t("workspace_picker_back_to_charts")}
            </Button>
            <ValueSetSearchContent
              system="system-observation"
              search={search}
              onSearchChange={setSearch}
              placeholder={t("workspace_picker_search_all")}
              showCode
              onSelect={(code) => {
                onCode(code);
                close();
              }}
            />
          </div>
        ) : (
          <Command>
            <CommandInput
              autoFocus
              aria-label={t("workspace_picker_search")}
              placeholder={t("workspace_picker_search")}
              value={search}
              onValueChange={setSearch}
            />
            <CommandList className="max-h-72">
              <CommandEmpty>
                <p className="p-3 text-sm text-soft-foreground">
                  {t("workspace_picker_no_match")}
                </p>
              </CommandEmpty>
              {groups.map((group) => (
                <CommandGroup key={group} heading={group}>
                  {presets
                    .filter((preset) => preset.group === group)
                    .map((preset) => (
                      <CommandItem
                        key={preset.key}
                        value={preset.key}
                        keywords={[preset.label, group]}
                        onSelect={() => {
                          onPreset(preset.key);
                          close();
                        }}
                      >
                        {preset.label}
                      </CommandItem>
                    ))}
                </CommandGroup>
              ))}
            </CommandList>
            <div className="border-t border-border p-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="w-full justify-start"
                onClick={() => setSearchAll(true)}
              >
                <Search aria-hidden="true" />
                <span className="truncate">
                  {search.trim()
                    ? t("workspace_picker_search_all_for", {
                        search: search.trim(),
                      })
                    : t("workspace_picker_search_all")}
                </span>
              </Button>
            </div>
          </Command>
        )}
      </PopoverContent>
    </Popover>
  );
}
