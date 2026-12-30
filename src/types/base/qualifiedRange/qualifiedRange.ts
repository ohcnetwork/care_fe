import { Code } from "@/types/base/code/code";
import { Condition, conditionSchema } from "@/types/base/condition/condition";
import Decimal from "decimal.js";
import { t } from "i18next";
import { z } from "zod";

export interface Interpretation {
  display: string;
  highlight?: boolean;
  code?: Code;
}

export interface NumericRange {
  interpretation: Interpretation;
  min?: string;
  max?: string;
}

export interface CustomValueSet {
  interpretation: Interpretation;
  valueset: string;
}

export enum InterpretationType {
  ranges = "ranges",
  valuesets = "valuesets",
}

export interface QualifiedRange {
  // used for local state management
  id?: number;
  title?: string;
  default_interpretation?: Interpretation;
  conditions?: Condition[];
  ranges: NumericRange[];
  normal_coded_value_set?: string;
  critical_coded_value_set?: string;
  abnormal_coded_value_set?: string;
  valueset_interpretation?: CustomValueSet[];
  _interpretation_type: InterpretationType;
}
//To do: Translations not being loaded for playwright tests, need to debug and fix
const interpretationSchema = z.object({
  display: z.string().trim().min(1, "Display is required"),
  highlight: z.boolean().optional(),
  code: z.object({ code: z.string(), display: z.string() }).optional(),
});

const defaultInterpretationSchema = z.object({
  display: z.string(),
  highlight: z.boolean().optional(),
  code: z.object({ code: z.string(), display: z.string() }).optional(),
});

// NumericRangeSpec accepts 20 digits with 6 decimal places. Validate the
// decimal value but keep the original string for display and submission.
const clinicalBoundSchema = z.string().refine(
  (value) => {
    const match = /^[+-]?(\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.exec(value);
    if (!match) return false;
    const bound = new Decimal(value);
    // Decimal.js can underflow to zero for extreme negative exponents.
    if (bound.isZero()) return !/[1-9]/.test(match[1]);
    return bound.abs().lt("1e14") && bound.decimalPlaces() <= 6;
  },
  { abort: true, error: () => t("observation_interpretation_invalid_bound") },
);

export const qualifiedRangeSchema = z.array(
  z
    .object({
      title: z.string().optional(),
      default_interpretation: defaultInterpretationSchema.optional(),
      conditions: z.array(conditionSchema).optional(),
      ranges: z.array(
        z
          .object({
            interpretation: interpretationSchema,
            min: clinicalBoundSchema.optional(),
            max: clinicalBoundSchema.optional(),
          })
          .refine(
            (data) => {
              if (data.min !== undefined || data.max !== undefined) return true;
              return false;
            },
            {
              message: "Either min or max value is required",
              path: ["min"],
            },
          )
          .refine(
            (data) => {
              // Only validate if both min and max exist
              if (data.min === undefined || data.max === undefined) return true;
              return new Decimal(data.min).lte(data.max);
            },
            {
              message: t("min_less_max_error"),
              path: ["max"],
            },
          ),
      ),
      normal_coded_value_set: z.string().optional(),
      critical_coded_value_set: z.string().optional(),
      abnormal_coded_value_set: z.string().optional(),
      valueset_interpretation: z
        .array(
          z.object({
            interpretation: interpretationSchema,
            valueset: z.string().min(1, t("required")),
          }),
        )
        .optional(),
      _interpretation_type: z.enum([
        InterpretationType.ranges,
        InterpretationType.valuesets,
      ]),
    })
    .superRefine((data, ctx) => {
      if (
        data.ranges?.length &&
        data.ranges.length > 0 &&
        data.valueset_interpretation?.length &&
        data.valueset_interpretation.length > 0
      ) {
        ctx.addIssue({
          code: "custom",
          message: t("ranges_valueset_conflict_error"),
          path: ["_interpretation_type"],
        });
      }
      if (
        data._interpretation_type === InterpretationType.ranges &&
        (!data.ranges || data.ranges.length === 0)
      ) {
        ctx.addIssue({
          code: "custom",
          message: t("required"),
          path: ["ranges"],
        });
      }
      if (
        data._interpretation_type === InterpretationType.valuesets &&
        (!data.valueset_interpretation ||
          data.valueset_interpretation.length === 0)
      ) {
        ctx.addIssue({
          code: "custom",
          message: t("required"),
          path: ["valueset_interpretation"],
        });
      }
    }),
) as z.ZodType<QualifiedRange[], QualifiedRange[]>;

export const getRangeSummary = (range: NumericRange) => {
  if (!range.min && !range.max) {
    return "";
  }
  if (!range.min) {
    return t("observation_interpretation_range_max_only", {
      display: range.interpretation.display,
      max: range.max,
    });
  }
  if (!range.max) {
    return t("observation_interpretation_range_min_only", {
      display: range.interpretation.display,
      min: range.min,
    });
  }
  return t("observation_interpretation_range_between", {
    display: range.interpretation.display,
    min: range.min,
    max: range.max,
  });
};

export const getValuesetSummary = (valueset: CustomValueSet) => {
  return t("observation_interpretation_valueset_summary", {
    display: valueset.interpretation.display,
    valueset: valueset.valueset,
  });
};
