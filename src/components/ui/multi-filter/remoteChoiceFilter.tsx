import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { Spinner } from "@/components/ui/spinner";

import query from "@/Utils/request/query";
import { LocationRead } from "@/types/location/location";
import locationApi from "@/types/location/locationApi";
import { getLocationPath } from "@/types/location/utils";
import { Organization } from "@/types/organization/organization";
import organizationApi from "@/types/organization/organizationApi";
import questionnaireApi from "@/types/questionnaire/questionnaireApi";

import { FilterChoiceItem } from "./filterChoiceItem";
import FilterHeader from "./filterHeader";
import {
  FilterMenuList,
  FilterMenuSearch,
  useFilterMenuSearch,
} from "./filterMenuSearch";
import {
  FilterValues,
  LocationFilterConfig,
  OrganizationFilterConfig,
  QuestionnaireFilterConfig,
  QuestionnaireFilterValue,
} from "./utils/Utils";

const SEARCH_DEBOUNCE_MS = 300;
const PAGE_SIZE = 30;

interface Choice {
  id: string;
  label: string;
  /** Shown under the label. */
  description?: string;
}

interface PickerProps<Config, Value> {
  filter: Config;
  selected: Value[];
  onFilterChange: (filterKey: string, values: FilterValues) => void;
  handleBack?: () => void;
  handleClose?: () => void;
}

/** A single-select picker over one page of server search results. */
function RemoteChoiceList({
  label,
  icon,
  searchPlaceholder,
  emptyMessage,
  choices,
  selectedId,
  isLoading,
  onChoose,
  handleBack,
  handleClose,
}: {
  label: string;
  icon?: React.ReactNode;
  searchPlaceholder: string;
  emptyMessage: string;
  choices: Choice[];
  selectedId?: string;
  isLoading: boolean;
  onChoose: (id: string) => void;
  handleBack?: () => void;
  handleClose?: () => void;
}) {
  const { t } = useTranslation();

  return (
    <div className="p-0">
      {(handleBack || handleClose) && (
        <FilterHeader
          label={label}
          icon={icon}
          onBack={handleBack}
          onClose={handleClose}
        />
      )}
      <div className="border-b p-3">
        <FilterMenuSearch placeholder={searchPlaceholder} onBack={handleBack} />
      </div>
      <FilterMenuList className="max-h-[30vh] overflow-y-auto p-3">
        {choices.map((choice) => (
          <FilterChoiceItem
            key={choice.id}
            checked={choice.id === selectedId}
            onChoose={() => onChoose(choice.id)}
          >
            <span className="min-w-0 break-words">
              {choice.label}
              {choice.description && (
                <span className="block text-xs text-muted-foreground">
                  {choice.description}
                </span>
              )}
            </span>
          </FilterChoiceItem>
        ))}
        {isLoading ? (
          <div
            role="status"
            className="flex items-center justify-center gap-2 px-2 py-4 text-center text-sm text-muted-foreground"
          >
            <Spinner className="size-4" />
            {t("loading")}
          </div>
        ) : (
          choices.length === 0 && (
            <div className="px-2 py-4 text-center text-sm text-muted-foreground">
              {emptyMessage}
            </div>
          )
        )}
      </FilterMenuList>
    </div>
  );
}

export function RenderQuestionnaireFilter({
  filter,
  selected,
  onFilterChange,
  handleBack,
  handleClose,
}: PickerProps<QuestionnaireFilterConfig, QuestionnaireFilterValue>) {
  const { t } = useTranslation();
  const { search } = useFilterMenuSearch();
  const { subjectType } = filter.meta;

  const { data, isLoading } = useQuery({
    queryKey: ["questionnaires", "filter", search, subjectType],
    queryFn: query.debounced(questionnaireApi.list, {
      queryParams: {
        title: search || undefined,
        subject_type: subjectType,
        status: "active",
        limit: PAGE_SIZE,
      },
      debounceInterval: search ? SEARCH_DEBOUNCE_MS : 0,
    }),
  });
  const questionnaires = data?.results ?? [];

  return (
    <RemoteChoiceList
      label={t(filter.label)}
      icon={filter.icon}
      searchPlaceholder={t("search_forms")}
      emptyMessage={t("no_results_found")}
      // Slugs are unique only per facility, so forms are told apart by id.
      choices={questionnaires.map(({ id, title }) => ({ id, label: title }))}
      selectedId={selected[0]?.id}
      isLoading={isLoading}
      onChoose={(id) => {
        const questionnaire = questionnaires.find((q) => q.id === id);
        if (questionnaire)
          onFilterChange(filter.key, [
            { id: questionnaire.id, title: questionnaire.title },
          ]);
      }}
      handleBack={handleBack}
      handleClose={handleClose}
    />
  );
}

export function RenderLocationFilter({
  filter,
  selected,
  onFilterChange,
  handleBack,
  handleClose,
  facilityId,
}: PickerProps<LocationFilterConfig, LocationRead> & {
  facilityId?: string;
}) {
  const { t } = useTranslation();
  const { search } = useFilterMenuSearch();

  // Name matches at any depth; the parent path is shown under each name.
  const { data, isLoading } = useQuery({
    queryKey: ["locations", facilityId, "filter", search],
    queryFn: query.debounced(locationApi.list, {
      pathParams: { facility_id: facilityId ?? "" },
      queryParams: {
        mode: "kind",
        name: search || undefined,
        limit: PAGE_SIZE,
      },
      debounceInterval: search ? SEARCH_DEBOUNCE_MS : 0,
    }),
    enabled: !!facilityId,
  });
  const locations = data?.results ?? [];

  if (!facilityId) {
    return (
      <div className="p-4 text-center text-sm text-muted-foreground">
        {t("facility_required_for_location_filter")}
      </div>
    );
  }

  return (
    <RemoteChoiceList
      label={t(filter.label)}
      icon={filter.icon}
      searchPlaceholder={t("search_locations")}
      emptyMessage={t("no_locations_found")}
      choices={locations.map((location) => ({
        id: location.id,
        label: location.name,
        description: getLocationPath(location, " → ", true),
      }))}
      selectedId={selected[0]?.id}
      isLoading={isLoading}
      onChoose={(id) => {
        const location = locations.find((l) => l.id === id);
        if (location) onFilterChange(filter.key, [location]);
      }}
      handleBack={handleBack}
      handleClose={handleClose}
    />
  );
}

export function RenderOrganizationFilter({
  filter,
  selected,
  onFilterChange,
  handleBack,
  handleClose,
}: PickerProps<OrganizationFilterConfig, Organization>) {
  const { t } = useTranslation();
  const { search } = useFilterMenuSearch();
  const { orgType } = filter.meta;

  const { data, isLoading } = useQuery({
    queryKey: ["organizations", orgType, "filter", search],
    queryFn: query.debounced(organizationApi.list, {
      queryParams: {
        org_type: orgType,
        name: search || undefined,
        limit: PAGE_SIZE,
      },
      debounceInterval: search ? SEARCH_DEBOUNCE_MS : 0,
    }),
  });
  const organizations = data?.results ?? [];

  return (
    <RemoteChoiceList
      label={t(filter.label)}
      icon={filter.icon}
      searchPlaceholder={t("search_organization")}
      emptyMessage={t("no_organization_found")}
      choices={organizations.map(({ id, name }) => ({ id, label: name }))}
      selectedId={selected[0]?.id}
      isLoading={isLoading}
      onChoose={(id) => {
        const organization = organizations.find((org) => org.id === id);
        if (organization) onFilterChange(filter.key, [organization]);
      }}
      handleBack={handleBack}
      handleClose={handleClose}
    />
  );
}
