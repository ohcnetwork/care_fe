import type { TFunction } from "i18next";
import type { z } from "zod";

import type { CareAppEncounterWidget } from "@/hooks/useCareAppEncounterWidgets";
import type { EncounterWorkspaceTemplate } from "@/types/workspace/encounterWorkspace";
import {
  CORE_WIDGET_REQUIREMENTS,
  getWidgetRequirements,
  worksWithoutEncounter,
} from "@/types/workspace/widgetAvailability";
import {
  getCoreWidgetConfigSchema,
  VITALS_MAX_CODES,
} from "@/types/workspace/widgetConfigSchemas";

import { workspaceWidgetLabel } from "./workspaceEditorCatalog";
import { TAB_ICONS } from "./workspaceTabIcons";
import { prepareWidgetConfigSchema } from "./workspaceWidgetSchema";

/**
 * Rules the JSON-schema form cannot express, reported as Zod issues so the
 * settings drawer and save-time validation show the same message.
 */
export function widgetConfigConsistencyIssues(
  config: Record<string, unknown>,
  t: TFunction,
): z.core.$ZodIssue[] {
  const issues: z.core.$ZodIssue[] = [];
  const issue = (path: PropertyKey[], message: string, input: unknown) =>
    issues.push({ code: "custom", path, message, input });

  const { tabs, default_tab: defaultTab } = config;
  if (
    Array.isArray(tabs) &&
    typeof defaultTab === "string" &&
    !tabs.includes(defaultTab)
  ) {
    issue(
      ["default_tab"],
      t("workspace_config_default_tab_not_selected"),
      defaultTab,
    );
  }

  // Range bands need a bound, in order; the schema cannot say either.
  const checkRanges = (ranges: unknown, path: PropertyKey[]) => {
    if (!Array.isArray(ranges)) return;
    ranges.forEach((range: { min?: unknown; max?: unknown }, index) => {
      if (range?.min === undefined && range?.max === undefined) {
        issue(
          [...path, index],
          t("workspace_measurement_range_missing"),
          range,
        );
      } else if (
        typeof range.min === "number" &&
        typeof range.max === "number" &&
        range.min > range.max
      ) {
        issue([...path, index, "max"], t("min_less_max_error"), range.max);
      }
    });
    // A critical limit cannot fall inside the normal range.
    const bound = (code: string, key: "min" | "max") => {
      const range = ranges.find(
        (item: { interpretation?: { code?: { code?: unknown } } }) =>
          item?.interpretation?.code?.code === code,
      ) as { min?: unknown; max?: unknown } | undefined;
      return typeof range?.[key] === "number" ? range[key] : undefined;
    };
    const normalFrom = bound("N", "min");
    const normalTo = bound("N", "max");
    const criticalBelow = bound("LL", "max");
    const criticalAbove = bound("HH", "min");
    if (
      (criticalBelow !== undefined &&
        normalFrom !== undefined &&
        criticalBelow > normalFrom) ||
      (criticalAbove !== undefined &&
        normalTo !== undefined &&
        criticalAbove < normalTo)
    ) {
      issue(path, t("workspace_range_out_of_order"), ranges);
    }
  };

  // Each set of ranges, and the age range of its conditions.
  const checkSets = (sets: unknown, path: PropertyKey[]) => {
    if (!Array.isArray(sets)) return;
    sets.forEach((set: { ranges?: unknown; conditions?: unknown }, index) => {
      checkRanges(set?.ranges, [...path, index, "ranges"]);
      if (!Array.isArray(set?.conditions)) return;
      set.conditions.forEach(
        (condition: { value?: { min?: unknown; max?: unknown } }, position) => {
          const { min, max } = condition?.value ?? {};
          if (typeof min === "number" && typeof max === "number" && min > max)
            issue(
              [...path, index, "conditions", position, "value", "max"],
              t("min_less_max_error"),
              max,
            );
        },
      );
    });
  };

  const { charts, rows } = config;
  if (Array.isArray(charts)) {
    charts.forEach(
      (chart: { series?: unknown; bucketHours?: unknown }, index) => {
        if (typeof chart?.bucketHours === "number" && 24 % chart.bucketHours) {
          issue(
            ["charts", index, "bucketHours"],
            t("workspace_chart_period_invalid"),
            chart.bucketHours,
          );
        }
        if (Array.isArray(chart?.series)) {
          chart.series.forEach(
            (series: { qualified_ranges?: unknown }, position) =>
              checkSets(series?.qualified_ranges, [
                "charts",
                index,
                "series",
                position,
                "qualified_ranges",
              ]),
          );
        }
      },
    );
  }
  if (Array.isArray(rows)) {
    rows.forEach((row: { qualified_ranges?: unknown }, index) =>
      checkSets(row?.qualified_ranges, ["rows", index, "qualified_ranges"]),
    );
    // The matrix reads every code of every row in one request.
    const codeCount = rows.reduce(
      (sum: number, row: { codes?: unknown }) =>
        sum + (Array.isArray(row?.codes) ? row.codes.length : 0),
      0,
    );
    if (codeCount > VITALS_MAX_CODES) {
      issue(
        ["rows"],
        t("workspace_vitals_picker_limit", { maximum: VITALS_MAX_CODES }),
        codeCount,
      );
    }
  }
  return issues;
}

export function workspaceWidgetIssues(
  template: EncounterWorkspaceTemplate,
  plugins: ReadonlyMap<string, CareAppEncounterWidget>,
  t: TFunction,
) {
  const issues: string[] = [];
  const pages = [
    ...template.pages.map((page) => ({ page, history: false })),
    ...(template.history_pages ?? []).map((page) => ({ page, history: true })),
  ];
  for (const { page, history } of pages) {
    if (page.kind !== "custom") continue;
    // Saved templates with an unknown icon still load and fall back to the
    // dashboard icon; new saves must pick one the tab can render.
    if (page.icon && !Object.hasOwn(TAB_ICONS, page.icon)) {
      issues.push(
        t("workspace_unsupported_tab_icon", {
          name: page.title,
          icon: page.icon,
        }),
      );
    }
    for (const column of page.columns) {
      for (const widget of column.widgets) {
        const plugin = plugins.get(widget.type);
        const schema =
          getCoreWidgetConfigSchema(widget.type, t) ?? plugin?.configSchema;
        const name = `${page.title}: ${widget.title ?? workspaceWidgetLabel(widget.type, plugins, t)}`;
        if (history) {
          // Unknown or unloaded plugin widgets stay saveable; they already
          // auto-hide wherever their requirements cannot be met.
          const known =
            !!plugin || Object.hasOwn(CORE_WIDGET_REQUIREMENTS, widget.type);
          if (
            known &&
            !worksWithoutEncounter(getWidgetRequirements(widget.type, plugin))
          ) {
            issues.push(t("workspace_incompatible_widget", { name }));
          }
          // History screens have no encounter, so a status filter would hide
          // the section for everyone.
          if (widget.visible_when) {
            issues.push(t("workspace_history_status_filter", { name }));
          }
        }
        const validator =
          schema &&
          prepareWidgetConfigSchema(schema, t, widget.type)?.validator;
        const config = widget.config ?? {};
        if (
          (validator && !validator.safeParse(config).success) ||
          (validator && widgetConfigConsistencyIssues(config, t).length)
        ) {
          issues.push(t("workspace_invalid_widget_settings", { name }));
        }
      }
    }
  }
  return issues;
}
