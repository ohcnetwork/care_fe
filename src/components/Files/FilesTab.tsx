import { t } from "i18next";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { FilesPage } from "@/components/Files/FileSubTab";

import { getPermissions } from "@/common/Permissions";

import { usePermissions } from "@/context/PermissionContext";
import { useCareAppTabKey, useCareAppTabs } from "@/hooks/useCareApps";
import { useQueryParams } from "@/lib/router/queryParams";
import { fileListSearch } from "@/lib/router/search/patient";
import {
  EncounterRead,
  inactiveEncounterStatus,
} from "@/types/emr/encounter/encounter";
import { PatientRead } from "@/types/emr/patient/patient";
import { ReportType } from "@/types/emr/report/report";
import { FileType } from "@/types/files/file";
import { ReportSubTab } from "./ReportSubTab";

export interface FilesTabsProps {
  type: FileType.ENCOUNTER | FileType.PATIENT;
  encounter?: EncounterRead;
  patient?: PatientRead;
  readOnly?: boolean;
}

const TAB_SCOPED_PARAMS = ["name", "is_archived", "page", "limit"];

export const FilesTab = ({
  patient,
  type,
  encounter,
  readOnly,
}: FilesTabsProps) => {
  const [qParams, setQParams] = useQueryParams(fileListSearch);

  const { hasPermission } = usePermissions();
  const { canWritePatient } = getPermissions(
    hasPermission,
    patient?.permissions ?? [],
  );
  const { canWriteEncounter } = getPermissions(
    hasPermission,
    encounter?.permissions ?? [],
  );

  const pluginTabs = useCareAppTabs<FilesTabsProps>("encounterFileTabs");
  const allowedTabs = ["all", "reports", ...Object.keys(pluginTabs)];
  const tabValue =
    qParams.file && allowedTabs.includes(qParams.file) ? qParams.file : "all";

  const canWriteCurrentEncounter =
    canWriteEncounter &&
    encounter &&
    !inactiveEncounterStatus.includes(encounter.status);

  const canEdit =
    !readOnly &&
    (type === FileType.ENCOUNTER ? canWriteCurrentEncounter : canWritePatient);

  const pluginTabKey = useCareAppTabKey(patient, encounter, [
    type,
    readOnly,
    canEdit,
  ]);

  const associatingId =
    {
      patient: patient?.id,
      encounter: encounter?.id,
    }[type] || "";

  return (
    <div className="space-y-4">
      <Tabs
        value={tabValue}
        onValueChange={(value) => {
          // Search, status and page belong to the tab that set them; carrying
          // them over could land the other tab on an empty or out-of-range page.
          const rest = Object.fromEntries(
            Object.entries(qParams).filter(
              ([key]) => !TAB_SCOPED_PARAMS.includes(key),
            ),
          );
          setQParams({ ...rest, file: value }, { overwrite: true });
        }}
      >
        <TabsList className={type != "encounter" ? "mt-2" : ""}>
          <TabsTrigger value="all">{t("files")}</TabsTrigger>
          <TabsTrigger value="reports">{t("reports")}</TabsTrigger>
          {Object.keys(pluginTabs).map((tab) => (
            <TabsTrigger key={tab} value={tab} className="capitalize">
              {t(tab)}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="all">
          <FilesPage
            type={type}
            encounter={encounter}
            patient={patient}
            associatingId={associatingId}
            canEdit={canEdit}
          />
        </TabsContent>

        <TabsContent value="reports">
          <ReportSubTab
            associatingId={associatingId}
            reportType={
              type === FileType.PATIENT
                ? ReportType.PATIENT_SUMMARY
                : ReportType.DISCHARGE_SUMMARY
            }
            facilityId={encounter?.facility?.id}
            patientId={patient?.id}
          />
        </TabsContent>

        {Object.entries(pluginTabs).map(([pluginName, Component]) => {
          return (
            <TabsContent key={pluginName} value={pluginName}>
              <Component
                key={pluginTabKey}
                type={type}
                patient={patient}
                encounter={encounter}
                readOnly={readOnly}
              />
            </TabsContent>
          );
        })}
      </Tabs>
    </div>
  );
};
