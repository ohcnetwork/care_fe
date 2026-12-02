import QuestionnaireResponsesList, {
  ResponseCard,
} from "@/components/Facility/ConsultationDetails/QuestionnaireResponsesList";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Drawer, DrawerContent, DrawerTrigger } from "@/components/ui/drawer";
import {
  dateFilter,
  organizationFilter,
  questionnaireFilter,
} from "@/components/ui/multi-filter/filterConfigs";
import MultiFilter from "@/components/ui/multi-filter/MultiFilter";
import useMultiFilterState from "@/components/ui/multi-filter/utils/useMultiFilterState";
import {
  FilterDateRange,
  QuestionnaireFilterValue,
  longDateRangeOptions,
} from "@/components/ui/multi-filter/utils/Utils";
import { ScrollArea } from "@/components/ui/scroll-area";
import useBreakpoints from "@/hooks/useBreakpoints";
import {
  useIsScopedQueryParams,
  useScopedQueryParams,
} from "@/hooks/useScopedQueryParams";
import { responseListSearch } from "@/lib/router/search/encounter";
import { cn } from "@/lib/utils";
import { Organization } from "@/types/organization/organization";
import organizationApi from "@/types/organization/organizationApi";
import { QuestionnaireResponse } from "@/types/questionnaire/questionnaireResponse";
import query from "@/Utils/request/query";
import {
  dateQueryString,
  formatDateTime,
  formatName,
  parseLocalDate,
} from "@/Utils/utils";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Menu } from "lucide-react";
import { ReactNode, useId, useState } from "react";
import { useTranslation } from "react-i18next";

interface LeftCardProps {
  response: QuestionnaireResponse;
  isActive: boolean;
  onClick: () => void;
}
function LeftCard({ response, isActive, onClick }: LeftCardProps) {
  const { t } = useTranslation();
  return (
    <Card
      onClick={onClick}
      className={cn(
        "cursor-pointer p-3 text-sm border hover:border-primary-500 transition-colors",
        isActive && "border-primary-600 bg-primary-50",
      )}
    >
      <div className="flex items-center justify-between">
        <div>
          <div className="mt-1 font-medium pb-1">
            {response.questionnaire?.title}
          </div>
          <div className="font-medium text-xs">
            {formatDateTime(response.created_date)}
          </div>
          <div className="text-gray-600">
            {t("filed_by")}{" "}
            <span className="font-medium text-gray-800">
              {formatName(response.created_by)}
            </span>
          </div>
        </div>
        {isActive && <ArrowRight className="size-4 text-gray-500" />}
      </div>
    </Card>
  );
}

interface LeftPanelProps {
  encounterId?: string;
  patientId: string;
  canAccess: boolean;
  responseId?: string;
  questionnaireSlug?: string;
  authorRoleId?: string;
  createdDateAfter?: string;
  createdDateBefore?: string;
  /** The form, author role and date filters. */
  filters: ReactNode;
  onResponseClick: (response: QuestionnaireResponse) => void;
}

function LeftPanel({
  encounterId,
  patientId,
  canAccess,
  responseId,
  questionnaireSlug,
  authorRoleId,
  createdDateAfter,
  createdDateBefore,
  filters,
  onResponseClick,
}: LeftPanelProps) {
  return (
    <>
      {filters}
      <div className="flex-1 overflow-y-auto">
        <QuestionnaireResponsesList
          encounterId={encounterId}
          patientId={patientId}
          canAccess={canAccess}
          questionnaireSlug={questionnaireSlug}
          authorRoleId={authorRoleId}
          createdDateAfter={createdDateAfter}
          createdDateBefore={createdDateBefore}
          renderItem={(response: QuestionnaireResponse) => (
            <LeftCard
              response={response}
              isActive={responseId === response.id}
              onClick={() => onResponseClick(response)}
            />
          )}
        />
      </div>
    </>
  );
}

interface EncounterResponsesTabProps {
  patientId: string;
  encounterId?: string;
  canAccess?: boolean;
  readOnly?: boolean;
  embedded?: boolean;
}

export const EncounterResponsesTab = ({
  patientId,
  encounterId,
  canAccess = true,
  readOnly = false,
  embedded = false,
}: EncounterResponsesTabProps) => {
  const { t } = useTranslation();
  const scoped = useIsScopedQueryParams();
  const id = useId();
  const [qParams, setQueryParams] = useScopedQueryParams(responseListSearch);

  const {
    questionnaireSlug,
    questionnaireTitle,
    responseId,
    role,
    created_date_after,
    created_date_before,
  } = qParams;

  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const isMobile = useBreakpoints({ default: true, md: false });

  const handleResponseClick = (response: QuestionnaireResponse) => {
    setQueryParams({ ...qParams, responseId: response.id });
    if (scoped) {
      // Several browsers can share one page, so scroll this instance's card
      // instead of changing the URL hash.
      document
        .getElementById(`${id}-${response.id}`)
        ?.scrollIntoView({ block: "start", behavior: "smooth" });
    } else {
      window.location.hash = `#response-${response.id}`;
    }
    if (isMobile) setIsDrawerOpen(false);
  };

  // The URL keeps only the role's id; the filter shows its name.
  const { data: roleOrganization } = useQuery({
    queryKey: ["organizations", "role", role, "selected"],
    queryFn: query(organizationApi.get, {
      pathParams: { id: role! },
      // A stale id (e.g. from a shared URL) leaves the filter empty.
      silent: true,
    }),
    enabled: !!role,
  });

  // A filter change also clears the selected response.
  const onFilterUpdate = (filterQuery: Record<string, unknown>) => {
    const { responseId: _responseId, ...next } = qParams;
    for (const [key, value] of Object.entries(filterQuery)) {
      switch (key) {
        case "questionnaire": {
          const questionnaire = value as QuestionnaireFilterValue | null;
          next.questionnaireSlug = questionnaire?.slug;
          next.questionnaireTitle = questionnaire?.title;
          break;
        }
        case "role":
          next.role = (value as Organization | null)?.id;
          break;
        case "created_date": {
          const range = value as FilterDateRange | null;
          next.created_date_after = range?.from && dateQueryString(range.from);
          next.created_date_before = range?.to && dateQueryString(range.to);
          break;
        }
      }
    }
    setQueryParams(next);
    if (!scoped)
      window.history.replaceState(
        window.history.state,
        "",
        window.location.href.split("#")[0],
      );
  };

  const {
    selectedFilters,
    handleFilterChange,
    handleOperationChange,
    handleClearAll,
    handleClearFilter,
  } = useMultiFilterState(
    [
      questionnaireFilter("questionnaire", t("form"), "encounter"),
      organizationFilter("role", t("author_role"), "role"),
      dateFilter("created_date", t("date"), longDateRangeOptions),
    ],
    onFilterUpdate,
    {
      questionnaire: questionnaireSlug
        ? [
            {
              slug: questionnaireSlug,
              title: questionnaireTitle || questionnaireSlug,
            },
          ]
        : undefined,
      role:
        role &&
        roleOrganization?.id === role &&
        roleOrganization.org_type === "role"
          ? [roleOrganization]
          : undefined,
      created_date:
        created_date_after || created_date_before
          ? {
              from: parseLocalDate(created_date_after),
              to: parseLocalDate(created_date_before),
            }
          : undefined,
    },
  );

  const filters = (
    <MultiFilter
      compact
      className="w-full"
      selectedFilters={selectedFilters}
      onFilterChange={handleFilterChange}
      onOperationChange={handleOperationChange}
      onClearAll={handleClearAll}
      onClearFilter={handleClearFilter}
      disabled={!canAccess}
    />
  );

  return (
    <div className="flex flex-col md:flex-row h-full">
      <div className="hidden md:flex md:w-1/5 flex flex-col gap-3 pt-1 md:h-full md:overflow-y-auto">
        <LeftPanel
          encounterId={encounterId}
          patientId={patientId}
          canAccess={canAccess}
          responseId={responseId}
          questionnaireSlug={questionnaireSlug}
          authorRoleId={role}
          createdDateAfter={created_date_after}
          createdDateBefore={created_date_before}
          filters={filters}
          onResponseClick={handleResponseClick}
        />
      </div>
      {isMobile && (
        <div className="p-3 border-b md:hidden flex justify-center">
          <Drawer open={isDrawerOpen} onOpenChange={setIsDrawerOpen}>
            <DrawerTrigger asChild>
              <Button variant="outline" size="sm" className="w-full">
                <Menu className="size-4 mr-2" />
                {t("view_responses")}
              </Button>
            </DrawerTrigger>
            <DrawerContent
              aria-describedby={undefined}
              height="fixed"
              className="p-1.5"
              onCloseAutoFocus={(e) => e.preventDefault()}
            >
              <div className="flex min-h-0 flex-1 flex-col gap-3 pt-3 pb-[env(safe-area-inset-bottom)]">
                <LeftPanel
                  encounterId={encounterId}
                  patientId={patientId}
                  canAccess={canAccess}
                  responseId={responseId}
                  questionnaireSlug={questionnaireSlug}
                  authorRoleId={role}
                  createdDateAfter={created_date_after}
                  createdDateBefore={created_date_before}
                  filters={filters}
                  onResponseClick={handleResponseClick}
                />
              </div>
            </DrawerContent>
          </Drawer>
        </div>
      )}
      <div className="flex-1 h-full overflow-y-auto">
        <ScrollArea
          key={[
            questionnaireSlug,
            role,
            created_date_after,
            created_date_before,
          ].join(":")}
          className="h-full"
        >
          <div className="space-y-4 p-3 overflow-anchor-auto">
            <QuestionnaireResponsesList
              encounterId={encounterId}
              patientId={patientId}
              embedded={embedded}
              canAccess={canAccess}
              readOnly={readOnly}
              questionnaireSlug={questionnaireSlug}
              authorRoleId={role}
              createdDateAfter={created_date_after}
              createdDateBefore={created_date_before}
              renderItem={(response: QuestionnaireResponse) => {
                return (
                  <div
                    key={response.id}
                    id={`${scoped ? id : "response"}-${response.id}`}
                    className="scroll-mt-24 [overflow-anchor:auto]"
                  >
                    <Card
                      className={cn(
                        "shadow-sm border rounded-lg",
                        responseId === response.id && "ring-2 ring-primary-500",
                      )}
                    >
                      <ResponseCard
                        item={response}
                        patientId={patientId}
                        encounterId={encounterId}
                        readOnly={readOnly}
                        embedded={embedded}
                        onTitleClick={() => {
                          setQueryParams({
                            ...qParams,
                            questionnaireSlug: response.questionnaire?.slug,
                            questionnaireTitle: response.questionnaire?.title,
                          });
                        }}
                      />
                    </Card>
                  </div>
                );
              }}
            />
          </div>
        </ScrollArea>
      </div>
    </div>
  );
};
