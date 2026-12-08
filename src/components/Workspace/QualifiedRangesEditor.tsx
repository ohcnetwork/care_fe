import { useQuery } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";
import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import { CompactConditionEditor } from "@/components/Billing/CompactConditionEditor";

import type { ConditionForm } from "@/types/base/condition/condition";
import observationDefinitionApi from "@/types/emr/observationDefinition/observationDefinitionApi";
import type { VitalsRowConfig } from "@/types/workspace/widgetConfigSchemas";
import query from "@/Utils/request/query";

import { RangeThresholdsEditor } from "./RangeThresholdsEditor";

export type QualifiedRangeConfig = NonNullable<
  VitalsRowConfig["qualified_ranges"]
>[number];
type ConditionConfig = NonNullable<QualifiedRangeConfig["conditions"]>[number];

const MAX_SETS = 5;

/**
 * The set a summary shows: the one for every patient, else the last, which
 * is the most general when sets go from specific to general.
 */
export function summarySet(sets: QualifiedRangeConfig[] = []) {
  return sets.find((set) => !set.conditions?.length) ?? sets.at(-1);
}

/** Leaves out the editor's own keys, and the title and conditions when empty. */
function cleanSet(set: QualifiedRangeConfig): QualifiedRangeConfig {
  const { title, conditions, ranges } = set;
  return {
    ...(title ? { title } : {}),
    ...(conditions?.length
      ? {
          conditions: conditions.map((condition) => {
            const { _conditionType, ...rest } = condition as ConditionConfig & {
              _conditionType?: string;
            };
            return rest as ConditionConfig;
          }),
        }
      : {}),
    ranges,
  };
}

/** Who a set is for, picked from the conditions observation definitions use. */
function ConditionsField({
  conditions,
  onChange,
}: {
  conditions: ConditionConfig[];
  onChange: (conditions: ConditionConfig[]) => void;
}) {
  const { t } = useTranslation();
  const { facilityId } = useParams({ strict: false });
  // Patient tags too: the server cannot read them when it interprets an
  // observation, but these ranges are read in the browser, with the patient.
  const { data: metrics = [] } = useQuery({
    queryKey: ["metrics"],
    queryFn: query(observationDefinitionApi.getAllMetrics),
  });
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-medium">{t("conditions")}</p>
      <CompactConditionEditor
        conditions={conditions as ConditionForm[]}
        availableMetrics={metrics}
        onChange={(next) => onChange(next as ConditionConfig[])}
        facilityId={facilityId}
      />
    </div>
  );
}

interface QualifiedRangesEditorProps {
  value: QualifiedRangeConfig[];
  /** Undefined when no set has ranges or conditions left. */
  onChange: (sets: QualifiedRangeConfig[] | undefined) => void;
  /** Shown beside the limits, such as "/min". */
  unit?: string;
  disabled?: boolean;
}

/**
 * What a reading means, for every patient or for some (by age, gender or
 * tags such as pregnancy), as the qualified ranges of observation
 * definitions. Ranges for every patient are edited as limits alone.
 */
export function QualifiedRangesEditor({
  value,
  onChange,
  unit,
  disabled = false,
}: QualifiedRangesEditorProps) {
  const { t } = useTranslation();
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const simple =
    !expanded &&
    value.length <= 1 &&
    !value[0]?.conditions?.length &&
    !value[0]?.title;

  const emit = (sets: QualifiedRangeConfig[]) => {
    const cleaned = sets.map(cleanSet);
    onChange(
      cleaned.some((set) => set.ranges.length || set.conditions?.length)
        ? cleaned
        : undefined,
    );
  };
  const update = (index: number, next: Partial<QualifiedRangeConfig>) =>
    emit(
      value.map((set, position) =>
        position === index ? { ...set, ...next } : set,
      ),
    );
  const move = (index: number, offset: -1 | 1) => {
    const next = [...value];
    [next[index], next[index + offset]] = [next[index + offset], next[index]];
    emit(next);
  };
  // A new set is for some patients, so it goes before the sets for everyone.
  const add = () => {
    setExpanded(true);
    onChange([{ conditions: [], ranges: [] }, ...value]);
  };
  const addButton = (
    <Button
      type="button"
      variant="outline"
      size="xs"
      disabled={disabled || value.length >= MAX_SETS}
      onClick={add}
    >
      <Plus aria-hidden="true" />
      {t("workspace_range_set_add")}
    </Button>
  );

  if (simple) {
    return (
      <div className="space-y-2">
        <RangeThresholdsEditor
          value={value[0]?.ranges ?? []}
          unit={unit}
          disabled={disabled}
          onChange={(ranges) => emit([{ ranges }])}
        />
        {addButton}
      </div>
    );
  }

  // A set without conditions holds for every patient, so the sets after it
  // never apply.
  const shadowed = value.findIndex(
    (set, index) => !set.conditions?.length && index < value.length - 1,
  );

  return (
    <fieldset disabled={disabled} className="space-y-2">
      <legend className="text-xs font-medium">
        {t("workspace_measurement_ranges")}
      </legend>
      <p className="text-xs leading-5 text-soft-foreground">
        {t("workspace_range_sets_hint")}
      </p>
      {value.map((set, index) => (
        <div
          key={index}
          role="group"
          aria-label={t("workspace_range_set", { number: index + 1 })}
          className="space-y-3 rounded-md border border-border p-3"
        >
          <div className="flex items-end gap-1">
            <div className="min-w-0 flex-1 space-y-1.5">
              <Label
                htmlFor={`${id}-${index}-title`}
                className="text-xs font-medium"
              >
                {t("workspace_range_set_title")}
              </Label>
              <Input
                id={`${id}-${index}-title`}
                value={set.title ?? ""}
                placeholder={
                  set.conditions?.length
                    ? t("workspace_range_set_title_placeholder")
                    : t("workspace_range_set_everyone")
                }
                onChange={(event) =>
                  update(index, { title: event.target.value })
                }
                className="h-8 text-sm shadow-none"
              />
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={t("workspace_range_set_move_up", {
                number: index + 1,
              })}
              disabled={index === 0}
              onClick={() => move(index, -1)}
            >
              <ArrowUp />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={t("workspace_range_set_move_down", {
                number: index + 1,
              })}
              disabled={index === value.length - 1}
              onClick={() => move(index, 1)}
            >
              <ArrowDown />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={t("workspace_range_set_remove", {
                number: index + 1,
              })}
              onClick={() =>
                emit(value.filter((_, position) => position !== index))
              }
            >
              <X />
            </Button>
          </div>
          <ConditionsField
            conditions={set.conditions ?? []}
            onChange={(conditions) => update(index, { conditions })}
          />
          {!set.conditions?.length && (
            <p className="text-xs text-soft-foreground">
              {t("workspace_range_set_everyone_hint")}
            </p>
          )}
          <RangeThresholdsEditor
            value={set.ranges}
            unit={unit}
            disabled={disabled}
            onChange={(ranges) => update(index, { ranges })}
          />
          {index === shadowed && (
            <p className="text-xs text-destructive">
              {t("workspace_range_set_shadows")}
            </p>
          )}
        </div>
      ))}
      {addButton}
    </fieldset>
  );
}
