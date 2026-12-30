import careConfig from "@careConfig";
import { useQuery } from "@tanstack/react-query";
import { ChevronsUpDown, FileText, X } from "lucide-react";
import { useId } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { FieldDescription, FieldLegend, FieldSet } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import { QuestionnaireSearch } from "@/components/Questionnaire/QuestionnaireSearch";

import FacilityOrganizationTreeSelect from "@/pages/Facility/settings/organizations/components/FacilityOrganizationTreeSelect";
import { ReferralDefaultCareTeam } from "@/pages/Facility/settings/referrals/ReferralDefaultCareTeam";
import { CareTeamDraftMember } from "@/types/careTeam/careTeam";
import { EncounterClass } from "@/types/emr/encounter/encounter";
import { FacilityOrganizationRead } from "@/types/facilityOrganization/facilityOrganization";
import questionnaireApi from "@/types/questionnaire/questionnaireApi";
import query from "@/Utils/request/query";

/** The shared Select does not emit empty values. */
const NO_ENCOUNTER_TYPE = "none";

interface Props {
  facilityId: string;
  encounterType: EncounterClass | null;
  encounterTypeOptions?: readonly EncounterClass[];
  onEncounterTypeChange: (encounterType: EncounterClass | null) => void;
  organizations: string[];
  onOrganizationsChange: (organizations: string[]) => void;
  /** Records for the saved organization IDs, so the selector can label them. */
  currentOrganizations?: FacilityOrganizationRead[];
  careTeam: CareTeamDraftMember[];
  onCareTeamChange: (careTeam: CareTeamDraftMember[]) => void;
  showCareTeamErrors?: boolean;
  questionnaireId: string | null;
  onQuestionnaireChange: (questionnaireId: string | null) => void;
  disabled?: boolean;
}

export function ScheduleEncounterDefaultsFields({
  facilityId,
  encounterType,
  encounterTypeOptions = careConfig.encounterClasses,
  onEncounterTypeChange,
  organizations,
  onOrganizationsChange,
  currentOrganizations,
  careTeam,
  onCareTeamChange,
  showCareTeamErrors,
  questionnaireId,
  onQuestionnaireChange,
  disabled,
}: Props) {
  const { t } = useTranslation();
  const encounterTypeId = useId();
  const questionnaireFieldId = useId();
  const { data: questionnaire, isLoading: isQuestionnaireLoading } = useQuery({
    queryKey: ["questionnaire", questionnaireId],
    queryFn: query(questionnaireApi.get, {
      pathParams: { id: questionnaireId ?? "" },
      silent: true,
    }),
    enabled: !!questionnaireId,
  });
  const questionnaireLabel = !questionnaireId
    ? t("not_specified")
    : (questionnaire?.title ??
      (isQuestionnaireLoading ? t("loading") : questionnaireId));

  return (
    <FieldSet className="gap-4 rounded-lg border border-gray-200 bg-white p-4">
      <div>
        <FieldLegend>{t("schedule_encounter_defaults")}</FieldLegend>
        <FieldDescription>
          {t("schedule_encounter_defaults_help")}
        </FieldDescription>
      </div>
      <fieldset disabled={disabled} className="min-w-0">
        <FacilityOrganizationTreeSelect
          facilityId={facilityId}
          value={organizations}
          knownOrganizations={currentOrganizations}
          onChange={(value) => onOrganizationsChange(value ?? [])}
          optional
        />
      </fieldset>
      <ReferralDefaultCareTeam
        facilityId={facilityId}
        value={careTeam}
        onChange={onCareTeamChange}
        showErrors={showCareTeamErrors}
        disabled={disabled}
        title={t("care_team")}
        titleVariant="legend"
        description={t("schedule_default_care_team_help")}
      />
      <FieldSet className="gap-3">
        <FieldLegend id={encounterTypeId}>{t("type_of_encounter")}</FieldLegend>
        <FieldDescription id={`${encounterTypeId}-help`}>
          {t("schedule_default_encounter_type_help")}
        </FieldDescription>
        <Select<EncounterClass | typeof NO_ENCOUNTER_TYPE>
          value={encounterType ?? NO_ENCOUNTER_TYPE}
          onValueChange={(value) =>
            onEncounterTypeChange(value === NO_ENCOUNTER_TYPE ? null : value)
          }
          disabled={disabled}
        >
          <SelectTrigger
            aria-labelledby={encounterTypeId}
            aria-describedby={`${encounterTypeId}-help`}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NO_ENCOUNTER_TYPE}>
              {t("not_specified")}
            </SelectItem>
            {encounterTypeOptions.map((value) => (
              <SelectItem key={value} value={value}>
                {t(`encounter_class__${value}`, { defaultValue: value })}
                {!careConfig.encounterClasses.includes(value) &&
                  ` (${t("unavailable")})`}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FieldSet>
      <FieldSet className="gap-3">
        <FieldLegend id={questionnaireFieldId}>
          {t("schedule_default_questionnaire")}
        </FieldLegend>
        <FieldDescription id={`${questionnaireFieldId}-help`}>
          {t("schedule_default_questionnaire_help")}
        </FieldDescription>
        <div className="flex min-w-0 items-center gap-2">
          <QuestionnaireSearch
            facilityId={facilityId}
            subjectType="encounter"
            disabled={disabled}
            onSelect={(selected) => onQuestionnaireChange(selected.id)}
            trigger={
              <Button
                type="button"
                variant="outline"
                role="combobox"
                aria-labelledby={questionnaireFieldId}
                aria-describedby={`${questionnaireFieldId}-help`}
                disabled={disabled}
                className="min-w-0 flex-1 justify-between font-normal"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <FileText className="size-4 shrink-0 text-gray-500" />
                  <span className="truncate">{questionnaireLabel}</span>
                </span>
                <ChevronsUpDown className="size-4 shrink-0 opacity-50" />
              </Button>
            }
          />
          {questionnaireId && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={t("clear")}
              disabled={disabled}
              onClick={() => onQuestionnaireChange(null)}
            >
              <X />
            </Button>
          )}
        </div>
      </FieldSet>
    </FieldSet>
  );
}
