// The Vite config loads this file in Node, which can't run the app's type
// modules (enums, `@/` imports). Import only from import-free modules here.
import { PaymentReconciliationPaymentMethod } from "../src/types/billing/paymentReconciliation/paymentMethod.ts";
import type { EncounterDischargeDisposition } from "../src/types/emr/encounter/encounter.ts";
import {
  ENCOUNTER_CLASS,
  ENCOUNTER_DISCHARGE_DISPOSITION,
} from "../src/types/emr/encounter/encounterCodes.ts";
import { parseCareApp } from "../src/Utils/careApps.ts";
import { backendsFor, toOrigin } from "../src/Utils/careUrlMap.ts";

import { z } from "zod";

const logoSchema = z.object({
  light: z.url(),
  dark: z.url(),
});

const customShortcutSchema = z.array(
  z.object({
    title: z.string(),
    description: z.string(),
    href: z.string(),
    icon: z.string().optional(),
    visible: z.boolean().optional(),
  }),
);

const booleanAsStringSchema = z
  .string()
  .refine((val) => val === "true" || val === "false", {
    message: "Must be a boolean",
  });

const numberAsString = z.string().refine((val) => !isNaN(parseInt(val)), {
  message: "Must be a valid number",
});

const positiveNumberAsString = z.string().refine(
  (val) => {
    const n = parseInt(val, 10);
    return !isNaN(n) && n > 0;
  },
  { message: "Must be a positive number greater than 0" },
);

const jsonAsStringSchema = z.string().refine(
  (val) => {
    try {
      JSON.parse(val);
      return true;
    } catch {
      return false;
    }
  },
  {
    message: "Not a valid JSON string",
  },
);

const logoSchemaString = jsonAsStringSchema
  .transform((val) => JSON.parse(val))
  .pipe(logoSchema);

const customShortcutsSchemaString = jsonAsStringSchema
  .transform((val) => JSON.parse(val))
  .pipe(customShortcutSchema);

const VALID_ROUNDING_METHODS = [
  "ROUND_UP",
  "ROUND_DOWN",
  "ROUND_CEIL",
  "ROUND_FLOOR",
  "ROUND_HALF_UP",
  "ROUND_HALF_DOWN",
  "ROUND_HALF_EVEN",
  "ROUND_HALF_CEIL",
  "ROUND_HALF_FLOOR",
];

const VALID_TOAST_POSITIONS = [
  "top-left",
  "top-center",
  "top-right",
  "bottom-left",
  "bottom-center",
  "bottom-right",
] as const;

/**
 * Schema for API URL map - validates that all keys are valid origins
 * and all values are valid URLs
 */
const apiUrlMapSchema = jsonAsStringSchema
  .transform((val) => JSON.parse(val))
  // Requires an object: Object.entries() below throws on null.
  .pipe(z.record(z.string(), z.string()))
  .refine(
    (map) => {
      return Object.entries(map).every(([origin, url]) => {
        try {
          new URL(origin);
          new URL(url);
          return true;
        } catch {
          return false;
        }
      });
    },
    {
      message:
        "All keys must be valid origins and all values must be valid URLs",
    },
  )
  .refine(
    (map) =>
      Object.keys(map).every((key) => {
        const origin = toOrigin(key);
        return !origin || backendsFor(map, origin).size === 1;
      }),
    { message: "Keys for the same origin must map to the same backend" },
  );

// Also checks runtime-env.js overrides in the browser (src/index.tsx).
export const envSchema = z
  .object({
    // An empty string is allowed and means "use relative, same-origin API requests".
    REACT_CARE_API_URL: z.url().or(z.literal("")).optional(),
    REACT_CARE_URL_MAP: apiUrlMapSchema.optional(),
    REACT_APP_TITLE: z.string(),
    REACT_APP_META_DESCRIPTION: z.string(),
    REACT_PUBLIC_URL: z.url(),
    REACT_APP_COVER_IMAGE: z.url(),
    REACT_SBOM_BASE_URL: z.url().optional(),
    REACT_APP_STORE_API_URL: z.url().or(z.literal("")).optional(),
    REACT_OHCN_URL: z.url().optional(),
    REACT_SENTRY_DSN: z.url().optional(),
    REACT_SENTRY_ENVIRONMENT: z.string().optional(),
    REACT_DEFAULT_PAYMENT_TERMS: z.string().optional(),
    REACT_DEFAULT_PAYMENT_METHOD: z
      .enum(PaymentReconciliationPaymentMethod)
      .optional(),
    REACT_TOAST_POSITION: z.enum(VALID_TOAST_POSITIONS).optional(),
    REACT_MAIN_LOGO: logoSchemaString.optional(),
    REACT_STATE_LOGO: logoSchemaString.optional(),
    REACT_CUSTOM_LOGO: logoSchemaString.optional(),
    REACT_CUSTOM_DESCRIPTION: z.string().optional(),
    REACT_CUSTOM_LOGO_ALT: logoSchemaString.optional(),
    REACT_MAPS_FALLBACK_URL_TEMPLATE: z.url().optional(),
    // Parsed the same way as careApps in care.config.ts.
    REACT_ENABLED_APPS: z
      .string()
      .refine(
        (val) =>
          !val ||
          val.split(",").every((app) => {
            try {
              parseCareApp(app);
              return true;
            } catch {
              return false;
            }
          }),
        { message: "Each entry must be 'org/repo' or 'org/repo@url'" },
      )
      .optional(),
    REACT_MFE_REGISTERED_COMPONENTS: z
      .string()
      .optional()
      .describe(
        "Optional: '*' or a comma-separated list of component names to register for plugin overrides",
      ),
    REACT_INJECTED_HEAD: z.string().optional(),
    REACT_INJECTED_HTML: z.string().optional(),
    REACT_RECAPTCHA_SITE_KEY: z.string(),
    REACT_APP_RESEND_OTP_TIMEOUT: positiveNumberAsString.optional(),
    REACT_APP_MAX_IMAGE_UPLOAD_SIZE_MB: positiveNumberAsString.optional(),
    REACT_APP_MAX_FILE_UPLOAD_SIZE_MB: positiveNumberAsString.optional(),
    REACT_QUESTIONNAIRE_RESPONSE_EDIT_WINDOW_MINUTES:
      positiveNumberAsString.optional(),
    REACT_PAGINATION_LIMIT_OFFSET_MAX_LIMIT: positiveNumberAsString.optional(),
    REACT_JWT_TOKEN_REFRESH_INTERVAL: positiveNumberAsString.optional(),
    REACT_DISABLE_PATIENT_LOGIN: booleanAsStringSchema.optional(),
    REACT_ENABLE_MINIMAL_PATIENT_REGISTRATION: booleanAsStringSchema.optional(),
    REACT_PATIENT_GLOBAL_EDIT_ACCESS_ENABLED: booleanAsStringSchema.optional(),
    REACT_APPOINTMENTS_DEFAULT_DATE_FILTER: numberAsString.optional(),
    REACT_APPOINTMENTS_USE_AVAILABILITY_STATS_API:
      booleanAsStringSchema.optional(),
    REACT_PAYMENT_LOCATION_REQUIRED: booleanAsStringSchema.optional(),
    REACT_ENCOUNTER_DEFAULT_DATE_FILTER: numberAsString.optional(),
    REACT_ENABLE_AUTO_INVOICE_AFTER_DISPENSE: booleanAsStringSchema.optional(),
    REACT_ENABLE_TOKEN_GENERATION_IN_PATIENT_HOME:
      booleanAsStringSchema.optional(),
    REACT_ENABLE_QUESTIONNAIRE_DRAFT: booleanAsStringSchema.optional(),
    REACT_ENABLE_UNCODED_ENTRIES: booleanAsStringSchema.optional(),
    REACT_INVENTORY_DEFAULT_TAX_INCLUSIVE: booleanAsStringSchema.optional(),
    REACT_INVENTORY_EXPIRY_MONTH_OFFSET: positiveNumberAsString.optional(),
    REACT_OPEN_SCHEDULE_AFTER_PATIENT_REGISTRATION:
      booleanAsStringSchema.optional(),
    REACT_OBSERVATION_PLOTS_CONFIG_URL: z.url().optional(),
    REACT_DEFAULT_COUNTRY: z.string().optional(),
    REACT_DEFAULT_COUNTRY_NAME: z.string().optional(),
    REACT_CDN_URLS: z
      .string()
      .optional()
      .transform((val) => val?.split(" "))
      .pipe(z.array(z.url()).optional())
      .describe("Optional: Space-separated list of CDN URLs"),
    REACT_ALLOWED_ENCOUNTER_CLASSES: z
      .string()
      .transform((val) => val.split(",").map((v) => v.trim()))
      .refine((values) => new Set(values).size === values.length, {
        message: "Duplicate encounter classes are not allowed",
      })
      .refine(
        (values) => values.every((v) => ENCOUNTER_CLASS.includes(v as any)),
        {
          message: "Invalid encounter classes",
        },
      )
      .optional(),
    REACT_ALLOWED_LOCALES: z.string().optional(),
    REACT_PATIENT_REG_MIN_GEO_ORG_LEVELS_REQUIRED: numberAsString.optional(),
    REACT_DEFAULT_ENCOUNTER_TYPE: z.string().optional(),
    REACT_DEFAULT_DISCHARGE_DISPOSITION: z.string().optional(),
    REACT_PATIENT_REGISTRATION_DEFAULT_GEO_ORG: z.uuid().optional(),
    REACT_CUSTOM_REMOTE_I18N_URL: z.url().optional(),
    REACT_CUSTOM_SHORTCUTS: customShortcutsSchemaString.optional(),
    REACT_AUTO_REFRESH_INTERVAL: positiveNumberAsString.optional(),
    REACT_AUTO_REFRESH_BY_DEFAULT: booleanAsStringSchema.optional(),
    REACT_APP_UPDATE_CHECK_INTERVAL: positiveNumberAsString.optional(),
    REACT_DECIMAL_PRECISION: positiveNumberAsString.optional(),
    REACT_ACCOUNTING_PRECISION: positiveNumberAsString.optional(),
    REACT_DECIMAL_ROUNDING_METHOD: z
      .string()
      .refine((val) => VALID_ROUNDING_METHODS.includes(val), {
        message: `Must be one of: ${VALID_ROUNDING_METHODS.join(", ")}`,
      })
      .optional(),
    REACT_MAX_DATAPOINTS_PER_UPSERT: positiveNumberAsString.optional(),
    REACT_MAX_FORM_DIALOG_FAVORITES: positiveNumberAsString.optional(),
    REACT_MEDICATION_VALUE_SET_SELECT_DEFAULT_TAB: z
      .enum(["product", "valueset"])
      .optional(),
  })
  .superRefine(async (data, ctx) => {
    if (data.REACT_CARE_API_URL === undefined && !data.REACT_CARE_URL_MAP) {
      ctx.addIssue({
        code: "custom",
        message:
          "Either REACT_CARE_API_URL or REACT_CARE_URL_MAP must be provided",
        path: ["REACT_CARE_API_URL"],
      });
    }

    const allowedClasses =
      data.REACT_ALLOWED_ENCOUNTER_CLASSES || ENCOUNTER_CLASS;

    if (
      data.REACT_DEFAULT_ENCOUNTER_TYPE &&
      !allowedClasses.includes(data.REACT_DEFAULT_ENCOUNTER_TYPE as any)
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Encounter class not in allowed encounter classes",
        path: ["REACT_DEFAULT_ENCOUNTER_TYPE"],
      });
    }

    if (
      data.REACT_DEFAULT_DISCHARGE_DISPOSITION &&
      !ENCOUNTER_DISCHARGE_DISPOSITION.includes(
        data.REACT_DEFAULT_DISCHARGE_DISPOSITION as EncounterDischargeDisposition,
      )
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Invalid discharge disposition",
        path: ["REACT_DEFAULT_DISCHARGE_DISPOSITION"],
      });
    }

    if (
      (data.REACT_SENTRY_DSN && !data.REACT_SENTRY_ENVIRONMENT) ||
      (data.REACT_SENTRY_ENVIRONMENT && !data.REACT_SENTRY_DSN)
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Sentry environment and DSN are both required",
        path: ["REACT_SENTRY_ENVIRONMENT", "REACT_SENTRY_DSN"],
      });
    }
  });

export default async function validateEnv(
  env: Record<string, string | undefined>,
) {
  const result = await envSchema.safeParseAsync(env);
  if (!result.success) {
    throw new Error(result.error.message);
  }
}
