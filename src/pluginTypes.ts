import type { ReportImageInsertion } from "@/components/Common/reportImageContext";
import { FilesTabsProps } from "@/components/Files/FilesTab";
import type { RegisteredGroupDefinition } from "@/components/QuestionnaireV2/groups/registry";
import { NavigationLink } from "@/components/ui/sidebar/nav-main";
import type { ActionDescriptor, ActionRunResult } from "@/lib/actions";
import type { OverrideCondition } from "@/lib/override";
import { PluginEncounterTabProps } from "@/pages/Encounters/EncounterShow";
import { SupplyDeliveryFormValues } from "@/pages/Facility/services/inventory/externalSupply/deliveryOrder/AddSupplyDeliveryForm";
import { InvoiceRead } from "@/types/billing/invoice/invoice";
import { DeviceDetail } from "@/types/device/device";
import { EncounterRead } from "@/types/emr/encounter/encounter";
import {
  PatientListRead,
  PatientRead,
  PublicPatientRead,
} from "@/types/emr/patient/patient";
import { FacilityRead } from "@/types/facility/facility";
import { PlugConfigMeta } from "@/types/plugConfig";
import { PublicAppointment } from "@/types/scheduling/schedule";
import { UserRead, UserReadMinimal } from "@/types/user/user";
import type { JSONSchema2020 } from "@/Utils/schema/types";
import { ComponentType, LazyExoticComponent, ReactNode } from "react";
import { UseFormReturn } from "react-hook-form";

type RouteParams<T extends string> =
  T extends `${string}:${infer Param}/${infer Rest}`
    ? { [_ in Param | keyof RouteParams<Rest>]: string }
    : T extends `${string}:${infer Param}`
      ? { [_ in Param]: string }
      : Record<string, never>;

type RouteFunction<T extends string> = (
  params: RouteParams<T>,
) => React.ReactNode;

/**
 * Plugin pages: a path pattern (`/a/:id`, `/a/*`) maps to a render function
 * that gets the path params. The host attaches each one as a route under the
 * signed-in layout (`src/lib/router/pluginRoutes.tsx`).
 */
export type AppRoutes = {
  [K in string]: RouteFunction<K>;
};

export type DoctorConnectButtonComponentType = React.FC<{
  user: UserReadMinimal;
}>;

/**
 * The agent contract. Scribe no longer receives a page's raw state and its
 * setter: it receives the actions the host is currently offering in this
 * scope, and one callback to invoke them. The host validates every call
 * (`lib/actions`), so a plugin can neither write a shape the page does not
 * expect nor reach a record outside the open session.
 *
 * Changing this shape requires a lockstep update in `care_scribe`.
 */
export type ScribeComponentType = React.FC<{
  actions: ActionDescriptor[];
  invoke: (actionId: string, input: unknown) => Promise<ActionRunResult>;
}>;

export type PatientHomeActionsComponentType = React.FC<{
  patient: PatientRead;
  facilityId?: string;
  className?: string;
}>;

export type EncounterActionsComponentType = React.FC<{
  encounter: EncounterRead;
  className?: string;
}>;

export type PatientInfoCardQuickActionsComponentType = React.FC<{
  encounter: EncounterRead;
  className?: string;
}>;

export type PatientInfoCardMarkAsCompleteComponentType = React.FC<{
  encounter: EncounterRead;
}>;

export type FacilityHomeActionsComponentType = React.FC<{
  facility: FacilityRead;
  className?: string;
}>;

export type PatientRegistrationFormComponentType = React.FC<{
  form: UseFormReturn<any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  facilityId?: string;
  patientId?: string;
  submitForm?: () => void;
}>;

export type PatientDetailsTabDemographyGeneralInfoComponentType = React.FC<{
  facilityId: string;
  patientId: string;
  patientData: PatientRead;
}>;

export type InvoiceRecordPaymentOptionsComponentType = React.FC<{
  facilityId: string;
  invoice: InvoiceRead;
}>;

export type PatientSearchActionsComponentType = React.FC<{
  facilityId: string;
  className?: string;
}>;

export type PatientInfoCardActionsComponentType = React.FC<{
  facilityId: string;
  patient: PatientRead | PatientListRead | PublicPatientRead;
  className?: string;
}>;

export type ServiceRequestComponentType = React.FC<{
  serviceRequestId: string;
}>;

/** The plugin owns study access, model routing and source image attachment. */
export interface ReportSuggestion {
  /** A captioned view of a field or specimen without slice coordinates. */
  illustration?: { caption: string; technique: string };
  /** Optional plain text for a new impression. Existing conclusions take priority. */
  impression?: string;
  /** A source slice in an ordered series. Only the target carries the finding. */
  keyImage?: {
    number: number;
    offsetMm: number;
    spacingMm: number;
    total: number;
  };
  findings: string[];
  fileId: string;
}

export interface ReportAssistant {
  id: string;
  provider: string;
  model: string;
  /** The selected model processes the CT volume locally in one operation. */
  volume?: boolean;
  total: number;
  reviewed: number;
  requested: boolean;
  acknowledge: () => void;
  analyze?: (
    reportId: string,
    signal: AbortSignal,
  ) => Promise<ReportSuggestion[]>;
  draft?: (notes: string, signal: AbortSignal) => Promise<string>;
}

export interface ReportPanelControls {
  assistant?: ReportAssistant;
  reportId?: string;
  selectReport: (id: string) => void;
  sourceIds?: string[];
  openSource?: (id: string) => void;
  incoming?: ReportImageInsertion;
  acknowledge?: () => void;
}

/** Order-level actions, mounted once even before a diagnostic report exists. */
export type ServiceRequestActionsComponentType = React.FC<{
  serviceRequestId: string;
  facilityId: string;
  patientId: string;
  readOnly: boolean;
  supportsReportAssistant?: boolean;
  renderReport?: (controls: ReportPanelControls) => React.ReactNode;
}>;

export type NoteMessageInputComponentType = React.FC<{
  message: string;
  setMessage: React.Dispatch<React.SetStateAction<string>>;
}>;

export type EncounterOverviewTopComponentType = React.FC<{
  encounter: EncounterRead;
  patientId: string;
  encounterId: string;
}>;

export type DiagnosticReportOverrideComponentType = React.FC<{
  observationDefinitions: {
    id: string;
    title?: string;
    code?: { code: string; display?: string };
    component?: { code: { code: string; display?: string } }[] | null;
    permitted_unit?: { code: string; display?: string; system?: string } | null;
    permitted_data_type?: string;
  }[];
  handleComponentValueChange: (
    definitionId: string,
    index: number,
    componentCode: string,
    value: string,
    unit: string,
  ) => void;
  handleValueChange: (
    definitionId: string,
    index: number,
    value: string,
  ) => void;
  handleUnitChange: (definitionId: string, index: number, unit: string) => void;
  disabled?: boolean;
}>;

export type DeliveryOrderActionsComponentType = React.FC<{
  facilityId: string;
  locationId: string;
}>;

export type SupplyDeliveryFormActionsComponentType = React.FC<{
  facilityId: string;
  deliveryOrderId: string;
  form: UseFormReturn<SupplyDeliveryFormValues>;
}>;

export type UserProfileSectionsComponentType = React.FC<{
  user: UserRead;
  isOwnProfile: boolean;
  className?: string;
}>;

/** Mounted once on every page, inside the router. For app-wide listeners or UI. */
export type GlobalMountComponentType = React.FC;
export type PatientPortalHomeSectionsComponentType = React.FC<{
  patient: PublicPatientRead;
}>;

export type PatientPortalAppointmentActionsComponentType = React.FC<{
  appointment: PublicAppointment;
}>;

export type SupportedPluginComponents = {
  GlobalMount: GlobalMountComponentType;
  DoctorConnectButtons: DoctorConnectButtonComponentType;
  Scribe: ScribeComponentType;
  PatientHomeActions: PatientHomeActionsComponentType;
  PatientInfoCardQuickActions: PatientInfoCardQuickActionsComponentType;
  EncounterActions: EncounterActionsComponentType;
  PatientInfoCardMarkAsComplete: PatientInfoCardMarkAsCompleteComponentType;
  FacilityHomeActions: FacilityHomeActionsComponentType;
  PatientRegistrationForm: PatientRegistrationFormComponentType;
  PatientDetailsTabDemographyGeneralInfo: PatientDetailsTabDemographyGeneralInfoComponentType;
  InvoiceRecordPaymentOptions: InvoiceRecordPaymentOptionsComponentType;
  PatientSearchActions: PatientSearchActionsComponentType;
  PatientInfoCardActions: PatientInfoCardActionsComponentType;
  ServiceRequestAction: ServiceRequestComponentType;
  ServiceRequestActions: ServiceRequestActionsComponentType;
  NoteMessageInput: NoteMessageInputComponentType;
  EncounterOverviewTop: EncounterOverviewTopComponentType;
  DiagnosticReportOverride: DiagnosticReportOverrideComponentType;
  PatientHomeQuickActions: PatientHomeActionsComponentType;
  DeliveryOrderActions: DeliveryOrderActionsComponentType;
  UserProfileSections: UserProfileSectionsComponentType;
  PatientPortalHomeSections: PatientPortalHomeSectionsComponentType;
  PatientPortalAppointmentActions: PatientPortalAppointmentActionsComponentType;
  SupplyDeliveryFormActions: SupplyDeliveryFormActionsComponentType;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type LazyComponent<T extends React.FC<any>> = LazyExoticComponent<T>;

export type PluginComponentMap = {
  [K in keyof SupportedPluginComponents]?: LazyComponent<
    SupportedPluginComponents[K]
  >;
};

export type PluginOrganizationTab = {
  name: string;
  slug: string;
  icon: ReactNode;
  component: React.FC<{ contextId: string; navOrganizationId?: string }>;
};

export type PluginDeviceManifest = {
  type: string; // This matches the `care_type` of the device
  icon?: React.FC<React.HTMLAttributes<HTMLElement>>;
  configureForm?: React.FC<{
    facilityId: string;
    metadata: Record<string, unknown>;
    onChange: (metadata: Record<string, unknown>) => void;
  }>;
  showPageCard?: React.FC<{ device: DeviceDetail; facilityId: string }>;
  encounterOverview?: React.FC<{ encounter: EncounterRead }>;
};

export interface PluginEncounterWidgetProps {
  patientId: string;
  encounterId: string;
  encounter: EncounterRead;
  facilityId?: string;
  title?: string;
  config: Record<string, unknown>;
  readOnly: boolean;
}

export type PluginEncounterWidgetComponent =
  | ComponentType<PluginEncounterWidgetProps>
  | LazyExoticComponent<ComponentType<PluginEncounterWidgetProps>>;

/** Patient history pages have no selected encounter, so both fields may be absent. */
export interface PluginPatientWidgetProps extends Omit<
  PluginEncounterWidgetProps,
  "encounterId" | "encounter"
> {
  encounterId?: string;
  encounter?: EncounterRead;
}

export type PluginPatientWidgetComponent =
  | ComponentType<PluginPatientWidgetProps>
  | LazyExoticComponent<ComponentType<PluginPatientWidgetProps>>;

interface PluginEncounterOnlyWidgetDefinition {
  component: PluginEncounterWidgetComponent;
  /** Object schema used by the workspace configuration editor. */
  configSchema: JSONSchema2020;
  /**
   * Name shown in the workspace editor and on the section header. Plain
   * English or an `"<app name>:<key>"` translation key, passed through `t()`
   * with itself as the fallback, like `configSchema` labels. Plain text must
   * leave out `:`, the namespace separator. Defaults to the widget type.
   */
  title?: string;
  /** One-line summary shown in the workspace editor. Translated like `title`. */
  description?: string;
  supportsPatientHistory?: false;
  /** The host hides this widget before mounting it in a closed encounter. */
  requiresActiveEncounter?: boolean;
}

interface PluginPatientHistoryWidgetDefinition {
  component: PluginPatientWidgetComponent;
  /** Object schema used by the workspace configuration editor. */
  configSchema: JSONSchema2020;
  /**
   * Name shown in the workspace editor and on the section header. Plain
   * English or an `"<app name>:<key>"` translation key, passed through `t()`
   * with itself as the fallback, like `configSchema` labels. Plain text must
   * leave out `:`, the namespace separator. Defaults to the widget type.
   */
  title?: string;
  /** One-line summary shown in the workspace editor. Translated like `title`. */
  description?: string;
  /**
   * The widget can be added to patient history pages. It receives the
   * selected encounter when there is one and must show patient-wide data
   * otherwise.
   */
  supportsPatientHistory: true;
  requiresActiveEncounter?: never;
}

export type PluginEncounterWidgetDefinition =
  PluginEncounterOnlyWidgetDefinition | PluginPatientHistoryWidgetDefinition;

/**
 * Plugin override definition for replacing registered components
 */
export type PluginOverride = {
  /** Key the target component was registered under with `register()`. */
  component: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  replacement: ComponentType<any> | LazyExoticComponent<ComponentType<any>>;
  condition?: OverrideCondition;
  /** Higher wins; default 0. */
  priority?: number;
  description?: string;
};

type SupportedPluginExtensions =
  "DoctorConnectButtons" | "PatientExternalRegistration";

export type PluginManifest = {
  plugin: string;
  routes?: AppRoutes;
  extends?: readonly SupportedPluginExtensions[];
  navItems?: NavigationLink[];
  billingNavItems?: NavigationLink[];
  userNavItems?: NavigationLink[];
  adminNavItems?: NavigationLink[];
  /**
   * Ids of sidebar links to hide (`NavigationLink.id`, e.g. `facility.billing`).
   * An item is hidden if any enabled plugin lists it. Hiding only removes the
   * link: the page stays reachable by URL.
   */
  hiddenNavItems?: readonly string[];
  organizationTabs?: PluginOrganizationTab[];
  components?: PluginComponentMap;
  encounterTabs?: Record<
    string,
    LazyComponent<React.FC<PluginEncounterTabProps>>
  >;
  encounterWidgets?: Record<
    string,
    | PluginEncounterWidgetDefinition
    /** @deprecated Supply a definition with configSchema for the configuration editor. */
    | PluginEncounterWidgetComponent
  >;
  encounterFileTabs?: Record<string, LazyComponent<React.FC<FilesTabsProps>>>;
  devices?: readonly PluginDeviceManifest[];
  overrides?: readonly PluginOverride[];
  /** Registered groups contribute ordinary child questions and their rendering. */
  registeredQuestionGroups?: readonly RegisteredGroupDefinition[];
};

export type PluginManifestWithMeta = PluginManifest & {
  meta: PlugConfigMeta;
};
