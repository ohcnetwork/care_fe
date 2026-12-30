import { useQuery } from "@tanstack/react-query";
import { Trans, useTranslation } from "react-i18next";

import { Spinner } from "@/components/ui/spinner";

import { AppliedSearchChips } from "@/components/Patient/patient-identifier-filter/AppliedSearchChips";
import {
  PatientFilterTextField,
  PatientFilterTextSearch,
  PatientIdentifierFilter,
} from "@/components/Patient/PatientIdentifierFilter";

import { navigate } from "@/lib/router/navigate";

import encounterApi from "@/types/emr/encounter/encounterApi";
import query from "@/Utils/request/query";

export type VisitField = "name" | "visit";

export interface SelectedPatient {
  id: string;
  name?: string;
}

/** What the URL applies: one search at a time. */
export interface AppliedEncounterSearch {
  name?: string;
  visitId?: string;
  patient?: SelectedPatient;
}

type PreviewQueryParams = Record<string, string | number | undefined>;

interface EncounterSearchProps {
  /** The list's filters without its search keys, for the visit counts. */
  previewQueryParams: PreviewQueryParams;
  /** What the URL applies, shown as removable chips before the input. */
  applied: AppliedEncounterSearch;
  onApplyText: (field: VisitField, term: string) => void;
  onRemoveText: () => void;
  onSelectPatient: (patient: SelectedPatient) => void;
  onRemovePatient: () => void;
  /** Removes every applied search (text and patient) in one URL update. */
  onClearAll: () => void;
  className?: string;
}

/**
 * Counts the visits a filter would show with the applied filters. It has its
 * own query keys, so it never changes the list.
 */
function VisitCount({
  field,
  term,
  previewQueryParams,
}: {
  field: VisitField;
  term: string;
  previewQueryParams: PreviewQueryParams;
}) {
  const { t } = useTranslation();
  const { data, isFetching } = useQuery({
    queryKey: ["encounter-search-preview", field, term, previewQueryParams],
    queryFn: query.debounced(encounterApi.list, {
      queryParams: {
        ...previewQueryParams,
        [field === "name" ? "name" : "external_identifier"]: term,
        limit: 1,
        offset: 0,
      },
    }),
  });
  if (isFetching || !data) return <Spinner className="size-3.5" />;
  return t("encounter_search_visit_count", { count: data.count });
}

function useVisitFields(
  previewQueryParams: PreviewQueryParams,
): PatientFilterTextField[] {
  const { t } = useTranslation();
  const visitField = (
    field: VisitField,
    rowKey: string,
  ): Pick<PatientFilterTextField, "row" | "preview"> => ({
    row: (term) => (
      <Trans
        i18nKey={rowKey}
        values={{ term }}
        components={{ strong: <strong className="font-semibold" /> }}
      />
    ),
    preview: (term) => (
      <VisitCount
        field={field}
        term={term}
        previewQueryParams={previewQueryParams}
      />
    ),
  });
  return [
    {
      value: "name",
      label: t("encounter_search_field_name"),
      placeholder: t("encounter_search_placeholder_name"),
      removeLabel: t("encounter_search_remove_name_filter"),
      ...visitField("name", "encounter_search_name_contains"),
    },
    {
      value: "visit",
      label: t("encounter_search_field_visit_id"),
      placeholder: t("encounter_search_placeholder_visit_id"),
      removeLabel: t("encounter_search_remove_visit_id_filter"),
      numeric: true,
      ...visitField("visit", "encounter_search_visit_id_contains"),
    },
  ];
}

/**
 * Visit name and ID search for a search outside the encounter list (the global
 * search, Search Patients): counts the facility's visits of any date, and
 * opens All Encounters filtered by the term.
 */
export function useFacilityVisitSearch(
  facilityId: string,
  onApply?: () => void,
): PatientFilterTextSearch {
  const { t } = useTranslation();
  const fields = useVisitFields({ facility: facilityId });
  return {
    fields,
    groupLabel: t("encounter_search_group_visits"),
    selectorLabel: t("encounter_search_filter_visits_by"),
    onApply: (field, value) => {
      onApply?.();
      navigate({
        to: "/facility/$facilityId/encounters/patients/all",
        params: { facilityId },
        search:
          field === "name" ? { name: value } : { external_identifier: value },
      });
    },
    // Nothing applies here: the list it opens shows the filter.
    onRemove: () => {},
    onClearAll: () => {},
  };
}

/**
 * The encounter list search: the patient search, which also filters visits
 * by name or visit ID.
 */
export function EncounterSearch({
  previewQueryParams,
  applied,
  onApplyText,
  onRemoveText,
  onSelectPatient,
  onRemovePatient,
  onClearAll,
  className,
}: EncounterSearchProps) {
  const { t } = useTranslation();
  const fields = useVisitFields(previewQueryParams);
  return (
    <PatientIdentifierFilter
      className={className}
      label={t("encounter_search_label")}
      placeholder={t("encounter_search_placeholder_auto")}
      description={t("encounter_search_description_auto")}
      scanLabelClassName="hidden @lg/toolbar:inline"
      patientId={applied.patient?.id}
      patientName={applied.patient?.name}
      onSelect={(id, name) =>
        id ? onSelectPatient({ id, name }) : onRemovePatient()
      }
      textSearch={{
        fields,
        groupLabel: t("encounter_search_group_visits"),
        selectorLabel: t("encounter_search_filter_visits_by"),
        applied: applied.name
          ? { field: "name", value: applied.name }
          : applied.visitId
            ? { field: "visit", value: applied.visitId }
            : undefined,
        onApply: (field, value) => onApplyText(field as VisitField, value),
        onRemove: onRemoveText,
        onClearAll,
      }}
    />
  );
}

/** The applied search as a row of chips of its own, below the toolbar on mobile. */
export function EncounterSearchChips({
  applied,
  onRemoveText,
  onRemovePatient,
}: {
  applied: AppliedEncounterSearch;
  onRemoveText: () => void;
  onRemovePatient: () => void;
}) {
  const { t } = useTranslation();
  const text = applied.name
    ? {
        field: t("encounter_search_field_name"),
        value: applied.name,
        removeLabel: t("encounter_search_remove_name_filter"),
      }
    : applied.visitId
      ? {
          field: t("encounter_search_field_visit_id"),
          value: applied.visitId,
          removeLabel: t("encounter_search_remove_visit_id_filter"),
        }
      : undefined;
  return (
    <AppliedSearchChips
      layout="row"
      text={text}
      patient={
        applied.patient && {
          name: applied.patient.name,
          scanned: applied.patient.name === t("scanned_patient"),
        }
      }
      onRemoveText={onRemoveText}
      onRemovePatient={onRemovePatient}
    />
  );
}
