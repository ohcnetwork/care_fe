import type { TFunction } from "i18next";
import { z } from "zod";

import { Classification } from "@/types/emr/activityDefinition/activityDefinition";
import { DiagnosticReportStatus } from "@/types/emr/diagnosticReport/diagnosticReport";
import {
  ENCOUNTER_CLASS,
  EncounterStatus,
} from "@/types/emr/encounter/encounter";
import {
  PLOT_CHART_TYPES,
  PLOT_SERIES_ROLES,
} from "@/types/emr/observation/plotConfig";
import { REFERRAL_STATUSES } from "@/types/emr/referral/referral";
import { Status } from "@/types/emr/serviceRequest/serviceRequest";
import type { JSONSchema2020, JSONSchemaProperty } from "@/Utils/schema/types";

const widgetLimitSchema = z.number().int().min(1).max(100).optional();

export const ENCOUNTER_SUMMARY_TABS = [
  "details",
  "actions",
  "reports",
] as const;

/** A subset of tabs plus the one that opens first. */
function tabsSchema<const T extends readonly [string, ...string[]]>(tabs: T) {
  return z.strictObject({
    tabs: z.array(z.enum(tabs)).min(1).max(tabs.length).optional(),
    default_tab: z.enum(tabs).optional(),
  });
}

/** The observation analyse endpoint accepts at most 20 codes per request. */
export const VITALS_MAX_CODES = 20;

const observationCodeSchema = z.strictObject({
  system: z.string().trim().min(1).meta({ pattern: "\\S" }),
  code: z.string().trim().min(1).meta({ pattern: "\\S" }),
  display: z.string().trim().min(1).meta({ pattern: "\\S" }),
});

const labelSchema = z.string().trim().min(1).meta({ pattern: "\\S" });

/**
 * A band of values and what a reading in it means, as in plots.json and
 * observation definitions. Bounds are inclusive; the first band wins.
 */
const measurementRangeSchema = z.strictObject({
  min: z.number().optional(),
  max: z.number().optional(),
  interpretation: z.strictObject({
    display: labelSchema,
    highlight: z.boolean().optional(),
    code: observationCodeSchema.optional(),
  }),
});

const ageUnitSchema = z.enum(["years", "months", "days"]);

/**
 * Who a set of ranges is for, as the conditions of observation definitions
 * put it: an age range, a gender, an encounter class, or any of some tags
 * (comma-separated ids), such as pregnancy.
 */
const measurementConditionSchema = z.union([
  z.strictObject({
    metric: z.literal("patient_age"),
    operation: z.literal("in_range"),
    value: z.strictObject({
      min: z.number().int().min(0),
      max: z.number().int().min(0),
      value_type: ageUnitSchema,
    }),
  }),
  z.strictObject({
    metric: z.literal("patient_age"),
    operation: z.literal("equality"),
    value: z.strictObject({
      value: z.number().int().min(0),
      value_type: ageUnitSchema,
    }),
  }),
  z.strictObject({
    metric: z.enum(["patient_gender", "encounter_class"]),
    operation: z.literal("equality"),
    value: labelSchema,
  }),
  z.strictObject({
    metric: z.enum(["patient_tag", "encounter_tag"]),
    operation: z.literal("has_tag"),
    value: z.strictObject({
      value: labelSchema,
      value_type: z.enum(["patient", "encounter"]).optional(),
    }),
  }),
]);

/** The codes that record one measurement; readings of all of them are one. */
const measurementCodesSchema = z.array(observationCodeSchema).min(1).max(5);
const measurementRangesSchema = z.array(measurementRangeSchema).max(10);

/**
 * Sets of ranges, each for the patients that meet all of its conditions, as
 * the qualified ranges of observation definitions. The first that holds applies.
 */
const measurementQualifiedRangesSchema = z
  .array(
    z.strictObject({
      title: labelSchema.optional(),
      conditions: z.array(measurementConditionSchema).max(5).optional(),
      ranges: measurementRangesSchema,
    }),
  )
  .max(5);
const precisionSchema = z.number().int().min(0).max(6);

/** One row of the vitals matrix: what it reads, and how its values are shown and flagged. */
export const vitalsRowConfigSchema = z.strictObject({
  label: labelSchema.optional(),
  codes: measurementCodesSchema,
  unit: observationCodeSchema.optional(),
  precision: precisionSchema.optional(),
  qualified_ranges: measurementQualifiedRangesSchema.optional(),
});
export type VitalsRowConfig = z.infer<typeof vitalsRowConfigSchema>;

export const vitalsConfigSchema = z.strictObject({
  /** Rows defined by the widget. They replace `codes`. */
  rows: z.array(vitalsRowConfigSchema).min(1).max(VITALS_MAX_CODES).optional(),
  codes: z.array(observationCodeSchema).min(1).max(VITALS_MAX_CODES).optional(),
});

export const outstandingOrdersConfigSchema = z.strictObject({
  category: z.enum(Classification).optional(),
  include_completed: z.boolean().optional(),
  include_on_hold: z.boolean().optional(),
  limit: widgetLimitSchema,
});

export const currentMedicationsConfigSchema = z.strictObject({
  sources: z.enum(["both", "prescriptions", "statements"]).optional(),
  limit: widgetLimitSchema,
});

export const recentEncountersConfigSchema = z.strictObject({
  care_team: z.enum(["all", "mine"]).optional(),
  care_team_user: z.string().trim().min(1).meta({ pattern: "\\S" }).optional(),
  encounter_class: z.enum(ENCOUNTER_CLASS).optional(),
  status: z.enum(EncounterStatus).optional(),
  exclude_current: z.boolean().optional(),
  limit: z.number().int().min(1).max(20).optional(),
});

/** One series of a chart: a measurement, and its part in the chart. */
const chartSeriesConfigSchema = z.strictObject({
  label: labelSchema.optional(),
  role: z.enum(PLOT_SERIES_ROLES).optional(),
  codes: measurementCodesSchema,
  qualified_ranges: measurementQualifiedRangesSchema.optional(),
});

/** One chart, in the shape of a plots.json group. */
export const chartConfigSchema = z.strictObject({
  id: labelSchema.optional(),
  title: labelSchema,
  type: z.enum(PLOT_CHART_TYPES).optional(),
  unit: observationCodeSchema.optional(),
  precision: precisionSchema.optional(),
  yAxis: z
    .strictObject({ min: z.number().optional(), max: z.number().optional() })
    .optional(),
  bucketHours: z.number().int().min(1).max(24).optional(),
  series: z.array(chartSeriesConfigSchema).min(1).max(8),
});
export type ChartConfig = z.infer<typeof chartConfigSchema>;

// The shape the chart and vitals editors read, without the rules a finished
// config must also follow (a title, one to five codes…), so a draft that
// breaks only those rules stays editable in them.
const draftText = z.string().optional();
const draftNumber = z.number().optional();
const draftCode = z.looseObject({
  system: draftText,
  code: draftText,
  display: draftText,
});
const draftMeasurement = {
  label: draftText,
  codes: z.array(draftCode),
  qualified_ranges: z
    .array(
      z.looseObject({
        title: draftText,
        conditions: z
          .array(z.looseObject({ metric: draftText, operation: draftText }))
          .optional(),
        ranges: z.array(
          z.looseObject({
            min: draftNumber,
            max: draftNumber,
            interpretation: z.looseObject({
              display: draftText,
              highlight: z.boolean().optional(),
              code: draftCode.optional(),
            }),
          }),
        ),
      }),
    )
    .optional(),
};
const chartsDraftSchema = z.array(
  z.looseObject({
    title: draftText,
    // The cards look the type up in their tables, so it must be one they know.
    type: z.enum(PLOT_CHART_TYPES).optional(),
    unit: draftCode.optional(),
    precision: draftNumber,
    bucketHours: draftNumber,
    yAxis: z.looseObject({ min: draftNumber, max: draftNumber }).optional(),
    series: z.array(z.looseObject({ ...draftMeasurement, role: draftText })),
  }),
);
const vitalsRowsDraftSchema = z.array(
  z.looseObject({
    ...draftMeasurement,
    unit: draftCode.optional(),
    precision: draftNumber,
  }),
);

/** Whether the chart editor can show a draft's charts. */
export const isChartsDraft = (value: unknown): value is ChartConfig[] =>
  chartsDraftSchema.safeParse(value).success;

/** Whether the vitals editor can show a draft's rows. */
export const isVitalsRowsDraft = (value: unknown): value is VitalsRowConfig[] =>
  vitalsRowsDraftSchema.safeParse(value).success;

/** Whether the vitals editor can show a draft's codes. */
export const isCodesDraft = (
  value: unknown,
): value is z.infer<typeof observationCodeSchema>[] =>
  z.array(draftCode).safeParse(value).success;

export const observationChartConfigSchema = z.strictObject({
  /** Charts defined by the widget. They replace `plot` and `groups`. */
  charts: z.array(chartConfigSchema).min(1).max(20).optional(),
  plot: z.string().trim().min(1).meta({ pattern: "\\S" }).optional(),
  groups: z
    .array(z.string().trim().min(1).meta({ pattern: "\\S" }))
    .min(1)
    .max(20)
    .optional(),
  height: z.number().int().min(120).max(600).optional(),
  columns: z.number().int().min(1).max(2).optional(),
});

export const encounterSummaryConfigSchema = tabsSchema(ENCOUNTER_SUMMARY_TABS);

export const responsesConfigSchema = z.strictObject({
  questionnaire: z.uuid().optional(),
  // Kept with the id so a copied workspace can find the form again.
  questionnaire_slug: z
    .string()
    .trim()
    .min(1)
    // JSON Schema cannot express trimming; require a non-whitespace character.
    .meta({ pattern: "\\S" })
    .optional(),
  include_other_encounters: z.boolean().optional(),
  only_unstructured: z.boolean().optional(),
  role: z.uuid().optional(),
  authored_by: z.enum(["anyone", "me"]).optional(),
  limit: widgetLimitSchema,
});

export const serviceRequestsConfigSchema = z.strictObject({
  status: z.enum(Status).exclude([Status.unknown]).optional(),
  limit: widgetLimitSchema,
});

export const referralsConfigSchema = z.strictObject({
  status: z.enum(REFERRAL_STATUSES).optional(),
  assigned_to_me: z.boolean().optional(),
  limit: widgetLimitSchema,
});

export const detectedIssuesConfigSchema = z.strictObject({
  limit: widgetLimitSchema,
});

export const diagnosticReportsConfigSchema = z.strictObject({
  // The server no longer accepts reports in the modified status.
  status: z
    .enum(DiagnosticReportStatus)
    .exclude([DiagnosticReportStatus.modified])
    .optional(),
  limit: widgetLimitSchema,
});

// These validators use only object, string, boolean, integer, array, and enum
// keywords, all supported by CARE's JSON Schema form contract.
function toJsonSchema(schema: z.ZodType): JSONSchema2020 {
  return z.toJSONSchema(schema, {
    target: "draft-2020-12",
    io: "input",
  }) as JSONSchema2020;
}
const responsesJsonSchema = toJsonSchema(responsesConfigSchema);
const serviceRequestsJsonSchema = toJsonSchema(serviceRequestsConfigSchema);
const referralsJsonSchema = toJsonSchema(referralsConfigSchema);
const detectedIssuesJsonSchema = toJsonSchema(detectedIssuesConfigSchema);
const diagnosticReportsJsonSchema = toJsonSchema(diagnosticReportsConfigSchema);
const vitalsJsonSchema = toJsonSchema(vitalsConfigSchema);
const outstandingOrdersJsonSchema = toJsonSchema(outstandingOrdersConfigSchema);
const currentMedicationsJsonSchema = toJsonSchema(
  currentMedicationsConfigSchema,
);
const recentEncountersJsonSchema = toJsonSchema(recentEncountersConfigSchema);
const observationChartJsonSchema = toJsonSchema(observationChartConfigSchema);
const encounterSummaryJsonSchema = toJsonSchema(encounterSummaryConfigSchema);

/** Replace a bare enum with titled options so the form shows labels. */
function titledEnum(
  property: JSONSchemaProperty,
  label: (value: string) => string,
): JSONSchemaProperty {
  const { enum: values, ...rest } = property;
  return {
    ...rest,
    oneOf: values!.map((value) => ({
      const: value,
      title: label(String(value)),
    })),
  };
}

function tabsProperties(
  schema: JSONSchema2020,
  t: TFunction,
  label: (value: string) => string,
): JSONSchema2020["properties"] {
  const properties = schema.properties!;
  return {
    tabs: {
      ...properties.tabs,
      items: titledEnum(properties.tabs.items!, label),
      title: t("workspace_widget_tabs"),
      description: t("workspace_widget_tabs_selection_hint"),
    },
    default_tab: {
      ...titledEnum(properties.default_tab, label),
      title: t("workspace_widget_default_tab"),
      description: t("workspace_widget_default_tab_hint"),
    },
  };
}

function limitProperty(
  property: JSONSchemaProperty,
  t: TFunction,
): JSONSchemaProperty {
  return {
    ...property,
    title: t("workspace_widget_recent_limit"),
    description: t("workspace_widget_limit_hint", {
      minimum: property.minimum,
      maximum: property.maximum,
    }),
  };
}

function responsesSchema(t: TFunction): JSONSchema2020 {
  const properties = responsesJsonSchema.properties!;
  return {
    ...responsesJsonSchema,
    title: t("questionnaire_responses"),
    properties: {
      questionnaire: {
        ...properties.questionnaire,
        title: t("workspace_widget_form"),
      },
      questionnaire_slug: {
        ...properties.questionnaire_slug,
        title: t("workspace_widget_form_slug"),
      },
      include_other_encounters: {
        ...properties.include_other_encounters,
        title: t("workspace_widget_include_other_encounters"),
        description: t("workspace_widget_include_other_encounters_hint"),
      },
      only_unstructured: {
        ...properties.only_unstructured,
        title: t("workspace_widget_unstructured"),
        description: t("workspace_widget_unstructured_hint"),
      },
      role: {
        ...properties.role,
        title: t("author_role"),
        description: t("author_role_filter_hint"),
      },
      authored_by: {
        ...titledEnum(properties.authored_by, (value) =>
          t(`workspace_widget_authored_by_${value}`),
        ),
        title: t("workspace_widget_authored_by"),
        description: t("workspace_widget_authored_by_hint"),
      },
      limit: limitProperty(properties.limit, t),
    },
  };
}

function serviceRequestsSchema(t: TFunction): JSONSchema2020 {
  const properties = serviceRequestsJsonSchema.properties!;
  return {
    ...serviceRequestsJsonSchema,
    title: t("service_requests"),
    properties: {
      status: {
        ...titledEnum(properties.status, (status) => t(status)),
        title: t("workspace_widget_request_status"),
        description: t("workspace_widget_request_status_hint"),
      },
      limit: limitProperty(properties.limit, t),
    },
  };
}

function vitalsSchema(t: TFunction): JSONSchema2020 {
  const properties = vitalsJsonSchema.properties!;
  const codeProperties = properties.codes.items!.properties!;
  return {
    ...vitalsJsonSchema,
    title: t("vitals"),
    properties: {
      rows: { ...properties.rows, title: t("workspace_widget_vital_rows") },
      codes: {
        ...properties.codes,
        title: t("workspace_widget_vital_codes"),
        description: t("workspace_widget_vital_codes_hint", {
          maximum: VITALS_MAX_CODES,
        }),
        items: {
          ...properties.codes.items,
          title: t("observation_code"),
          properties: {
            system: { ...codeProperties.system, title: t("system") },
            code: { ...codeProperties.code, title: t("code") },
            display: { ...codeProperties.display, title: t("display") },
          },
        },
      },
    },
  };
}

function outstandingOrdersSchema(t: TFunction): JSONSchema2020 {
  const properties = outstandingOrdersJsonSchema.properties!;
  return {
    ...outstandingOrdersJsonSchema,
    title: t("workspace_outstanding_orders"),
    properties: {
      category: {
        ...titledEnum(properties.category, (category) => t(category)),
        title: t("category"),
        description: t("workspace_widget_order_category_hint"),
      },
      include_completed: {
        ...properties.include_completed,
        title: t("workspace_widget_include_completed"),
        description: t("workspace_widget_include_completed_hint"),
      },
      include_on_hold: {
        ...properties.include_on_hold,
        title: t("workspace_widget_include_on_hold"),
        description: t("workspace_widget_include_on_hold_hint"),
      },
      limit: limitProperty(properties.limit, t),
    },
  };
}

function currentMedicationsSchema(t: TFunction): JSONSchema2020 {
  const properties = currentMedicationsJsonSchema.properties!;
  return {
    ...currentMedicationsJsonSchema,
    title: t("workspace_current_medications"),
    properties: {
      sources: {
        ...titledEnum(properties.sources, (source) =>
          t(`workspace_widget_medication_sources_${source}`),
        ),
        title: t("workspace_widget_medication_sources"),
        description: t("workspace_widget_medication_sources_hint"),
      },
      limit: limitProperty(properties.limit, t),
    },
  };
}

function recentEncountersSchema(t: TFunction): JSONSchema2020 {
  const properties = recentEncountersJsonSchema.properties!;
  return {
    ...recentEncountersJsonSchema,
    title: t("workspace_recent_encounters"),
    properties: {
      care_team: {
        ...titledEnum(properties.care_team, (option) =>
          t(`workspace_widget_care_team_${option}`),
        ),
        title: t("workspace_widget_care_team_filter"),
        description: t("workspace_widget_care_team_filter_hint"),
      },
      care_team_user: {
        ...properties.care_team_user,
        title: t("workspace_widget_care_team_user"),
        description: t("workspace_widget_care_team_user_hint"),
      },
      encounter_class: {
        ...titledEnum(properties.encounter_class, (value) =>
          t(`encounter_class__${value}`),
        ),
        title: t("encounter_class"),
        description: t("workspace_widget_encounter_class_hint"),
      },
      status: {
        ...titledEnum(properties.status, (value) =>
          t(`encounter_status__${value}`),
        ),
        title: t("status"),
        description: t("workspace_widget_encounter_status_hint"),
      },
      exclude_current: {
        ...properties.exclude_current,
        title: t("workspace_widget_exclude_current"),
        description: t("workspace_widget_exclude_current_hint"),
      },
      limit: limitProperty(properties.limit, t),
    },
  };
}

function observationChartSchema(t: TFunction): JSONSchema2020 {
  const properties = observationChartJsonSchema.properties!;
  return {
    ...observationChartJsonSchema,
    title: t("workspace_observation_chart"),
    properties: {
      charts: { ...properties.charts, title: t("workspace_widget_charts") },
      plot: {
        ...properties.plot,
        title: t("workspace_widget_chart_plot"),
        description: t("workspace_widget_chart_plot_hint"),
      },
      groups: {
        ...properties.groups,
        items: {
          ...properties.groups.items,
          title: t("workspace_widget_chart_group"),
        },
        title: t("workspace_widget_chart_groups"),
        description: t("workspace_widget_chart_groups_hint"),
      },
      height: {
        ...properties.height,
        title: t("workspace_widget_chart_height"),
        description: t("workspace_widget_chart_height_hint", {
          minimum: properties.height.minimum,
          maximum: properties.height.maximum,
        }),
      },
      columns: {
        ...properties.columns,
        title: t("workspace_widget_chart_columns"),
        description: t("workspace_widget_chart_columns_hint"),
      },
    },
  };
}

function encounterSummarySchema(t: TFunction): JSONSchema2020 {
  return {
    ...encounterSummaryJsonSchema,
    title: t("workspace_encounter_summary"),
    properties: tabsProperties(encounterSummaryJsonSchema, t, (value) =>
      t(value),
    ),
  };
}

function noConfigSchema(t: TFunction): JSONSchema2020 {
  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    title: t("workspace_config_title"),
    description: t("workspace_widget_no_config_options"),
    properties: {},
    // These widgets ignore config today. Preserve opaque saved keys unchanged.
    additionalProperties: true,
  };
}

function referralsSchema(t: TFunction): JSONSchema2020 {
  const properties = referralsJsonSchema.properties!;
  const { enum: statuses, ...statusProperty } = properties.status;
  return {
    ...referralsJsonSchema,
    title: t("referrals"),
    properties: {
      status: {
        ...statusProperty,
        oneOf: statuses!.map((status) => ({
          const: status,
          title: t(`referral_status_${status}`),
        })),
        title: t("referral_filter_status"),
        description: t("workspace_widget_referral_status_hint"),
      },
      assigned_to_me: {
        ...properties.assigned_to_me,
        title: t("assigned_to_me"),
      },
      limit: {
        ...limitProperty(properties.limit, t),
        description: t("workspace_widget_referral_limit_hint"),
      },
    },
  };
}

function detectedIssuesSchema(t: TFunction): JSONSchema2020 {
  const properties = detectedIssuesJsonSchema.properties!;
  return {
    ...detectedIssuesJsonSchema,
    title: t("detected_issues"),
    properties: {
      limit: {
        ...limitProperty(properties.limit, t),
        description: t("workspace_widget_detected_issue_limit_hint"),
      },
    },
  };
}

function diagnosticReportsSchema(t: TFunction): JSONSchema2020 {
  const properties = diagnosticReportsJsonSchema.properties!;
  return {
    ...diagnosticReportsJsonSchema,
    title: t("workspace_test_results"),
    properties: {
      status: {
        ...titledEnum(properties.status, (status) => t(status)),
        title: t("workspace_widget_report_status"),
        description: t("workspace_widget_report_status_hint"),
      },
      limit: {
        ...limitProperty(properties.limit, t),
        description: t("workspace_widget_test_results_limit_hint"),
      },
    },
  };
}

const coreConfigSchemas = {
  allergies: noConfigSchema,
  symptoms: noConfigSchema,
  diagnosis: noConfigSchema,
  procedures: noConfigSchema,
  vitals: vitalsSchema,
  questionnaire_responses: responsesSchema,
  service_requests: serviceRequestsSchema,
  outstanding_orders: outstandingOrdersSchema,
  current_medications: currentMedicationsSchema,
  recent_encounters: recentEncountersSchema,
  referrals: referralsSchema,
  detected_issues: detectedIssuesSchema,
  diagnostic_reports: diagnosticReportsSchema,
  quick_actions: noConfigSchema,
  favorite_forms: noConfigSchema,
  draft_forms: noConfigSchema,
  encounter_tags: noConfigSchema,
  locations: noConfigSchema,
  care_team: noConfigSchema,
  departments: noConfigSchema,
  hospitalization: noConfigSchema,
  discharge: noConfigSchema,
  audit_logs: noConfigSchema,
  encounter_actions: noConfigSchema,
  reports: noConfigSchema,
  observation_chart: observationChartSchema,
  account: noConfigSchema,
  encounter_summary: encounterSummarySchema,
  encounter_extensions: noConfigSchema,
} satisfies Record<string, (t: TFunction) => JSONSchema2020>;

export type CoreWidgetConfigType = keyof typeof coreConfigSchemas;
export const ENCOUNTER_WIDGET_TYPES: readonly string[] =
  Object.keys(coreConfigSchemas);

/** Unknown and plugin widgets obtain their schemas from their own definitions. */
export function getCoreWidgetConfigSchema(
  type: string,
  t: TFunction,
): JSONSchema2020 | undefined {
  if (!Object.hasOwn(coreConfigSchemas, type)) return undefined;
  return coreConfigSchemas[type as CoreWidgetConfigType](t);
}
