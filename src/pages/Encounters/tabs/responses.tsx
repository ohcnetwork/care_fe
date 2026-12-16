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
import { Menu } from "lucide-react";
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
    <button
      type="button"
      onClick={onClick}
      aria-current={isActive || undefined}
      className={cn(
        "relative flex w-full flex-col gap-0.5 rounded-lg border border-border bg-background px-3 py-2.5 text-left text-sm transition hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        // The bar marks the response that is open on the right.
        "after:pointer-events-none after:absolute after:inset-y-2.5 after:left-0 after:w-1 after:rounded-r-full after:bg-primary after:opacity-0 aria-[current]:border-stronger-border aria-[current]:bg-muted aria-[current]:after:opacity-100",
      )}
    >
      <span className="line-clamp-2 font-medium text-foreground">
        {response.questionnaire?.title}
      </span>
      <span className="truncate text-xs text-muted-foreground">
        {t("filed_by")}{" "}
        <span className="font-medium text-foreground">
          {formatName(response.created_by)}
        </span>
      </span>
      <span className="text-xs text-muted-foreground tabular-nums">
        {formatDateTime(response.created_date)}
      </span>
    </button>
  );
}

interface LeftPanelProps {
  encounterId?: string;
  patientId: string;
  canAccess: boolean;
  responseId?: string;
  questionnaireId?: string;
  questionnaireSlug?: string;
  authorRoleId?: string;
  createdDateAfter?: string;
  createdDateBefore?: string;
  onResponseClick: (response: QuestionnaireResponse) => void;
}

function LeftPanel({
  encounterId,
  patientId,
  canAccess,
  responseId,
  questionnaireId,
  questionnaireSlug,
  authorRoleId,
  createdDateAfter,
  createdDateBefore,
  onResponseClick,
}: LeftPanelProps) {
  return (
    <>
      <div className="flex-1 overflow-y-auto">
        <QuestionnaireResponsesList
          encounterId={encounterId}
          patientId={patientId}
          canAccess={canAccess}
          questionnaireId={questionnaireId}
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
  /** The page heading, drawn on the same row as the filters. */
  heading?: ReactNode;
}

export const EncounterResponsesTab = ({
  patientId,
  encounterId,
  canAccess = true,
  readOnly = false,
  embedded = false,
  heading,
}: EncounterResponsesTabProps) => {
  const { t } = useTranslation();
  const scoped = useIsScopedQueryParams();
  const id = useId();
  const [qParams, setQueryParams] = useScopedQueryParams(responseListSearch);

  const {
    questionnaire,
    questionnaireSlug,
    questionnaireTitle,
    responseId,
    role,
    created_date_after,
    created_date_before,
  } = qParams;
  const legacySlug = questionnaire ? undefined : questionnaireSlug;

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
          const form = value as QuestionnaireFilterValue | null;
          next.questionnaire = form?.id;
          next.questionnaireTitle = form?.title;
          next.questionnaireSlug = undefined;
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
      questionnaire:
        questionnaire || legacySlug
          ? [
              {
                id: questionnaire ?? "",
                title: questionnaireTitle || legacySlug || t("form"),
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
      align="end"
      selectedFilters={selectedFilters}
      onFilterChange={handleFilterChange}
      onOperationChange={handleOperationChange}
      onClearAll={handleClearAll}
      onClearFilter={handleClearFilter}
      disabled={!canAccess}
    />
  );

  return (
    <div className="flex h-full flex-col">
      <div className="mb-3 flex min-w-0 items-center justify-between gap-2">
        {heading}
        <div className="ml-auto min-w-0">{filters}</div>
      </div>
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <div className="hidden shrink-0 flex-col md:flex md:h-full md:w-60 md:overflow-y-auto md:pr-1 lg:w-72">
          <LeftPanel
            encounterId={encounterId}
            patientId={patientId}
            canAccess={canAccess}
            responseId={responseId}
            questionnaireId={questionnaire}
            questionnaireSlug={legacySlug}
            authorRoleId={role}
            createdDateAfter={created_date_after}
            createdDateBefore={created_date_before}
            onResponseClick={handleResponseClick}
          />
        </div>
        {isMobile && (
          <div className="mb-3 flex justify-center md:hidden">
            <Drawer open={isDrawerOpen} onOpenChange={setIsDrawerOpen}>
              <DrawerTrigger asChild>
                <Button variant="outline" className="w-full">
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
                <div className="flex min-h-0 flex-1 flex-col pt-3 pb-[env(safe-area-inset-bottom)]">
                  <LeftPanel
                    encounterId={encounterId}
                    patientId={patientId}
                    canAccess={canAccess}
                    responseId={responseId}
                    questionnaireId={questionnaire}
                    questionnaireSlug={legacySlug}
                    authorRoleId={role}
                    createdDateAfter={created_date_after}
                    createdDateBefore={created_date_before}
                    onResponseClick={handleResponseClick}
                  />
                </div>
              </DrawerContent>
            </Drawer>
          </div>
        )}
        <div className="h-full min-w-0 flex-1 overflow-y-auto md:pl-3">
          <ScrollArea
            key={[
              questionnaire ?? legacySlug,
              role,
              created_date_after,
              created_date_before,
            ].join(":")}
            className="h-full"
          >
            <div className="overflow-anchor-auto pb-3">
              <QuestionnaireResponsesList
                encounterId={encounterId}
                patientId={patientId}
                embedded={embedded}
                canAccess={canAccess}
                readOnly={readOnly}
                questionnaireId={questionnaire}
                questionnaireSlug={legacySlug}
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
                          "rounded-lg border border-border shadow-none",
                          // Inset, so the scroll area does not clip it.
                          responseId === response.id &&
                            "border-primary ring-1 ring-primary ring-inset",
                        )}
                      >
                        <ResponseCard
                          item={response}
                          patientId={patientId}
                          encounterId={encounterId}
                          readOnly={readOnly}
                          embedded={embedded}
                          onTitleClick={(questionnaireId) => {
                            setQueryParams({
                              ...qParams,
                              questionnaire: questionnaireId,
                              questionnaireSlug: undefined,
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
    </div>
  );
};
