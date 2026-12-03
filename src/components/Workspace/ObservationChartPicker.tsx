import { useQuery } from "@tanstack/react-query";
import { useId } from "react";
import { useTranslation } from "react-i18next";

import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import { plotsConfigQueryOptions } from "@/pages/Encounters/utils/plotsConfigQuery";

interface ObservationChartPickerProps {
  plot?: string;
  groups?: string[];
  disabled?: boolean;
  onChange: (next: { plot?: string; groups?: string[] }) => void;
}

/** Chooses a plot and its chart groups from the plots configuration. */
export function ObservationChartPicker({
  plot,
  groups,
  disabled = false,
  onChange,
}: ObservationChartPickerProps) {
  const { t } = useTranslation();
  const id = useId();
  const { data: plots, isLoading } = useQuery(plotsConfigQueryOptions);
  const selectedPlot =
    (plot ? plots?.find((candidate) => candidate.id === plot) : plots?.[0]) ??
    undefined;
  const plotGroups = selectedPlot?.groups ?? [];
  // Groups are saved by id; widgets saved before ids name them by title.
  const selectedGroups = groups ? new Set(groups) : undefined;
  const isSelected = (group: { id: string; title: string }) =>
    !selectedGroups ||
    selectedGroups.has(group.id) ||
    selectedGroups.has(group.title);
  const selectedCount = plotGroups.filter(isSelected).length;

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor={`${id}-plot`} className="text-sm font-medium">
          {t("workspace_widget_chart_plot")}
        </Label>
        <Select
          value={selectedPlot?.id ?? ""}
          disabled={disabled || isLoading || !plots?.length}
          onValueChange={(value) =>
            // Groups belong to a plot, so a new plot starts with all of them.
            onChange({ plot: value, groups: undefined })
          }
        >
          <SelectTrigger id={`${id}-plot`} className="w-full">
            <SelectValue
              placeholder={
                isLoading ? t("loading") : t("workspace_widget_chart_plot")
              }
            />
          </SelectTrigger>
          <SelectContent>
            {plots?.map((candidate) => (
              <SelectItem key={candidate.id} value={candidate.id}>
                {candidate.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-xs leading-5 text-soft-foreground">
          {t("workspace_widget_chart_plot_hint")}
        </p>
      </div>
      {plotGroups.length > 0 && (
        <fieldset disabled={disabled} className="space-y-2">
          <legend className="text-sm font-medium">
            {t("workspace_widget_chart_groups")}
          </legend>
          <div className="space-y-2 rounded-lg border border-border p-3">
            {plotGroups.map((group, index) => {
              const checked = isSelected(group);
              return (
                <div key={group.id} className="flex items-center gap-2.5">
                  <Checkbox
                    id={`${id}-group-${index}`}
                    checked={checked}
                    // At least one chart must remain.
                    disabled={disabled || (checked && selectedCount === 1)}
                    onCheckedChange={(state) => {
                      const next = plotGroups.filter((candidate) =>
                        candidate === group ? state : isSelected(candidate),
                      );
                      onChange({
                        plot: selectedPlot?.id,
                        // Every group selected means no filter at all.
                        groups:
                          next.length === plotGroups.length
                            ? undefined
                            : next.map((candidate) => candidate.id),
                      });
                    }}
                  />
                  <Label
                    htmlFor={`${id}-group-${index}`}
                    className="text-sm leading-5 font-normal"
                  >
                    {group.title}
                  </Label>
                </div>
              );
            })}
          </div>
          <p className="text-xs leading-5 text-soft-foreground">
            {t("workspace_widget_chart_groups_hint")}
          </p>
        </fieldset>
      )}
    </div>
  );
}
