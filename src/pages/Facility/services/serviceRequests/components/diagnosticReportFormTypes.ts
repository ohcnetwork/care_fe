import type { ReportPanelControls } from "@/pluginTypes";
import { Code } from "@/types/base/code/code";
import { Interpretation } from "@/types/base/qualifiedRange/qualifiedRange";
import { DiagnosticReportRead } from "@/types/emr/diagnosticReport/diagnosticReport";
import { ObservationStatus } from "@/types/emr/observation/observation";
import { ObservationDefinitionRead } from "@/types/emr/observationDefinition/observationDefinition";
import {
  ServiceRequestReadSpec,
  Status as ServiceRequestStatus,
} from "@/types/emr/serviceRequest/serviceRequest";
import { SpecimenRead } from "@/types/emr/specimen/specimen";
import { SpecimenDefinitionRead } from "@/types/emr/specimenDefinition/specimenDefinition";
import type { Ref } from "react";

export interface DiagnosticReportFormProps {
  patientId: string;
  facilityId: string;
  serviceRequestId: string;
  observationDefinitions: ObservationDefinitionRead[];
  diagnosticReports: DiagnosticReportRead[];
  activityDefinition?: {
    diagnostic_report_codes?: Code[];
    classification?: string;
    specimen_requirements?: SpecimenDefinitionRead[];
    observation_result_requirements?: ObservationDefinitionRead[];
  };
  specimens: SpecimenRead[];
  disableEdit: boolean;
  serviceRequestStatus: ServiceRequestStatus;
  serviceRequestCategory: ServiceRequestReadSpec["category"];
  onReportSaved: (report: SavedReportSignal) => void;
}

export interface SavedReportSignal {
  id: string;
  savedAt: number;
}

export interface ComponentValue {
  value: string;
  unit: string;
  interpretation?: Interpretation;
}

export interface ObservationValue {
  id: string;
  value: string;
  unit: string;
  interpretation?: Interpretation;
  status: ObservationStatus;
  components: Record<string, ComponentValue>;
}

export interface ObservationsByDefinition {
  [definitionId: string]: ObservationValue[];
}

export interface DiagnosticReportItemProps {
  report: DiagnosticReportRead;
  patientId: string;
  serviceRequestId: string;
  observationDefinitions: ObservationDefinitionRead[];
  disableEdit: boolean;
  facilityId: string;
  isMultipleDiagnosticReport: boolean;
  onReportSaved: (report: SavedReportSignal) => void;
}

/** The order's report panel: the report form plus the panel's controls. */
export interface ReportWorkspaceProps extends DiagnosticReportFormProps {
  controls: ReportPanelControls;
}

/** One report open in the panel, keyed by its id. */
export interface ReportWorkspaceEditorProps extends ReportWorkspaceProps {
  summary: DiagnosticReportRead;
  ref: Ref<() => void>;
}
