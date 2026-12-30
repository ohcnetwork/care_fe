/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />
interface ImportMetaEnv {
  readonly REACT_APP_TITLE: string;
  readonly REACT_APP_META_DESCRIPTION: string;
  readonly REACT_APP_COVER_IMAGE: string;
  readonly REACT_PUBLIC_URL: string;
  readonly REACT_SBOM_BASE_URL?: string;
  readonly REACT_APP_STORE_API_URL?: string;
  readonly REACT_CARE_API_URL?: string;
  readonly REACT_CARE_URL_MAP?: string;
  readonly REACT_MFE_REGISTERED_COMPONENTS?: string;
  readonly REACT_OHCN_URL?: string;
  readonly REACT_MAIN_LOGO?: string;
  readonly REACT_STATE_LOGO?: string;
  readonly REACT_CUSTOM_LOGO?: string;
  readonly REACT_CUSTOM_LOGO_ALT?: string;
  readonly REACT_RECAPTCHA_SITE_KEY?: string;
  readonly REACT_JWT_TOKEN_REFRESH_INTERVAL?: string;
  readonly REACT_DEFAULT_ENCOUNTER_TYPE?: string;
  readonly REACT_DEFAULT_DISCHARGE_DISPOSITION?: string;
  readonly REACT_ENCOUNTER_DEFAULT_DATE_FILTER?: string;
  readonly REACT_APPOINTMENTS_DEFAULT_DATE_FILTER?: string;
  readonly REACT_APPOINTMENTS_USE_AVAILABILITY_STATS_API?: string;
  readonly REACT_PAYMENT_LOCATION_REQUIRED?: string;
  readonly REACT_DEFAULT_PAYMENT_METHOD?: string;
  readonly REACT_TOAST_POSITION?: string;
  readonly REACT_ALLOWED_ENCOUNTER_CLASSES?: string;
  readonly REACT_ALLOWED_LOCALES?: string;
  readonly REACT_ENABLED_APPS?: string;
  readonly REACT_ENABLED_DEV_TOOLS?: string;
  readonly REACT_DEFAULT_PAYMENT_TERMS?: string;
  readonly REACT_OBSERVATION_PLOTS_CONFIG_URL?: string;
  readonly REACT_APP_RESEND_OTP_TIMEOUT?: string;
  readonly REACT_APP_MAX_IMAGE_UPLOAD_SIZE_MB?: string;
  readonly REACT_APP_MAX_FILE_UPLOAD_SIZE_MB?: string;
  readonly REACT_QUESTIONNAIRE_RESPONSE_EDIT_WINDOW_MINUTES?: string;
  readonly REACT_PAGINATION_LIMIT_OFFSET_MAX_LIMIT?: string;
  readonly REACT_PATIENT_REG_MIN_GEO_ORG_LEVELS_REQUIRED?: string;
  readonly REACT_PATIENT_REGISTRATION_DEFAULT_GEO_ORG?: string;
  readonly REACT_ENABLE_MINIMAL_PATIENT_REGISTRATION?: string;
  readonly REACT_PATIENT_GLOBAL_EDIT_ACCESS_ENABLED?: string;
  readonly REACT_DISABLE_PATIENT_LOGIN?: string;
  readonly REACT_ENABLE_QUESTIONNAIRE_DRAFT?: string;
  readonly REACT_ENABLE_UNCODED_ENTRIES?: string;
  readonly REACT_CUSTOM_REMOTE_I18N_URL?: string;
  readonly REACT_ENABLE_AUTO_INVOICE_AFTER_DISPENSE?: string;
  readonly REACT_ENABLE_TOKEN_GENERATION_IN_PATIENT_HOME?: string;
  readonly REACT_INVENTORY_DEFAULT_TAX_INCLUSIVE?: string;
  readonly REACT_INVENTORY_EXPIRY_MONTH_OFFSET?: string;
  readonly REACT_OPEN_SCHEDULE_AFTER_PATIENT_REGISTRATION?: string;
  readonly REACT_AUTO_REFRESH_INTERVAL?: string;
  readonly REACT_AUTO_REFRESH_BY_DEFAULT?: string;
  readonly REACT_APP_UPDATE_CHECK_INTERVAL?: string;
  readonly REACT_DECIMAL_PRECISION?: string;
  readonly REACT_ACCOUNTING_PRECISION?: string;
  readonly REACT_DECIMAL_ROUNDING_METHOD?: string;
  readonly REACT_MAX_FORM_DIALOG_FAVORITES?: string;
  readonly REACT_MAX_DATAPOINTS_PER_UPSERT?: string;
  readonly REACT_MEDICATION_VALUE_SET_SELECT_DEFAULT_TAB?: string;

  // Plugins related envs...
  readonly REACT_SENTRY_DSN?: string;
  readonly REACT_SENTRY_ENVIRONMENT?: string;
  readonly REACT_DEFAULT_COUNTRY?: string;
  readonly REACT_DEFAULT_COUNTRY_NAME?: string;
  readonly REACT_MAPS_FALLBACK_URL_TEMPLATE?: string;
  readonly REACT_CUSTOM_SHORTCUTS?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

interface Window {
  /** Set by /runtime-env.js; overrides `import.meta.env` in care.config.ts. */
  __CARE_RUNTIME_ENV__?: Partial<ImportMetaEnv>;
}

declare module "@fontsource/*";
