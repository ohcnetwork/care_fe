import { AuthorRoleFilter } from "@/components/Facility/ConsultationDetails/AuthorRoleFilter";
import QuestionnaireResponsesList, {
  ResponseCard,
} from "@/components/Facility/ConsultationDetails/QuestionnaireResponsesList";
import { QuestionnaireSearch } from "@/components/Questionnaire/QuestionnaireSearch";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Drawer, DrawerContent, DrawerTrigger } from "@/components/ui/drawer";
import { DateFilterButton } from "@/components/ui/multi-filter/dateFilter";
import { dateFilter } from "@/components/ui/multi-filter/filterConfigs";
import {
  FilterDateRange,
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
import { QuestionnaireResponse } from "@/types/questionnaire/questionnaireResponse";
import {
  dateQueryString,
  formatDateTime,
  formatName,
  parseLocalDate,
} from "@/Utils/utils";
import { ArrowRight, ChevronDown, Menu, X } from "lucide-react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";

interface LeftCardProps {
  response: QuestionnaireResponse;
  isActive: boolean;
  onClick: () => void;
  showTitle?: boolean;
}
function LeftCard({
  response,
  isActive,
  onClick,
  showTitle = true,
}: LeftCardProps) {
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
          {showTitle && (
            <div className="mt-1 font-medium pb-1">
              {response.questionnaire?.title}
            </div>
          )}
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
  questionnaireTitle: string;
  questionnaireSlug?: string;
  authorRoleId?: string;
  onAuthorRoleChange: (roleId?: string) => void;
  createdDateAfter?: string;
  createdDateBefore?: string;
  onDateChange: (range: FilterDateRange) => void;
  handleQuestionnaireChange: (
    questionnaireSlug?: string,
    questionnaireTitle?: string,
  ) => void;
  onResponseClick: (response: QuestionnaireResponse) => void;
}

function LeftPanel({
  encounterId,
  patientId,
  canAccess,
  responseId,
  questionnaireTitle,
  questionnaireSlug,
  authorRoleId,
  onAuthorRoleChange,
  createdDateAfter,
  createdDateBefore,
  onDateChange,
  handleQuestionnaireChange,
  onResponseClick,
}: LeftPanelProps) {
  const { t } = useTranslation();

  return (
    <>
      <div className="relative w-full pb-2">
        <QuestionnaireSearch
          placeholder={
            questionnaireSlug ? questionnaireTitle : t("select_forms")
          }
          subjectType="encounter"
          onSelect={(q) => {
            handleQuestionnaireChange(q.slug, q.title);
          }}
          trigger={
            <Button
              variant="outline"
              role="combobox"
              className="w-full border shadow-xs border-primary-600 justify-between h-auto min-h-[2.5rem] py-2"
            >
              <div className="flex justify-start items-center gap-2 text-primary-800 flex-1">
                <span className="text-left whitespace-normal break-words">
                  {questionnaireSlug ? questionnaireTitle : t("select_forms")}
                </span>
              </div>
              <div className="flex items-center gap-1 flex-shrink-0 ml-2">
                {questionnaireSlug && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleQuestionnaireChange();
                    }}
                    className="h-5 w-5 p-0 hover:bg-gray-100"
                  >
                    <X className="size-4" />
                  </Button>
                )}
                {!questionnaireSlug && (
                  <ChevronDown className="size-4 flex-shrink-0" />
                )}
              </div>
            </Button>
          }
        />
      </div>
      <AuthorRoleFilter
        value={authorRoleId}
        onChange={onAuthorRoleChange}
        disabled={!canAccess}
      />
      <div className="space-y-1.5">
        <DateFilterButton
          filter={dateFilter("created_date", t("date"), longDateRangeOptions)}
          selected={{
            from: parseLocalDate(createdDateAfter),
            to: parseLocalDate(createdDateBefore),
          }}
          onFilterChange={(_, value) =>
            onDateChange(Array.isArray(value) ? {} : (value as FilterDateRange))
          }
          className="w-full max-w-none justify-start"
        />
        {(createdDateAfter || createdDateBefore) && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-auto px-0 py-1 text-xs"
            onClick={() => onDateChange({})}
          >
            {t("clear_date_filter")}
          </Button>
        )}
      </div>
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
              showTitle={!questionnaireSlug}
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

  const handleQuestionnaireChange = (
    questionnaireSlug?: string,
    questionnaireTitle?: string,
  ) => {
    if (questionnaireSlug && questionnaireTitle) {
      setQueryParams({ ...qParams, questionnaireSlug, questionnaireTitle });
    } else {
      const {
        questionnaireSlug: _questionnaireSlug,
        questionnaireTitle: _questionnaireTitle,
        ...rest
      } = qParams;
      setQueryParams(rest);
    }
  };

  // A filter change also clears the selected response.
  const handleFilterChange = (filters: Record<string, string | undefined>) => {
    const { responseId: _responseId, ...rest } = qParams;
    setQueryParams({ ...rest, ...filters });
    if (!scoped)
      window.history.replaceState(
        window.history.state,
        "",
        window.location.href.split("#")[0],
      );
  };

  const handleAuthorRoleChange = (roleId?: string) =>
    handleFilterChange({ role: roleId });

  const handleDateChange = ({ from, to }: FilterDateRange) =>
    handleFilterChange({
      created_date_after: from && dateQueryString(from),
      created_date_before: to && dateQueryString(to),
    });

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
          onAuthorRoleChange={handleAuthorRoleChange}
          createdDateAfter={created_date_after}
          createdDateBefore={created_date_before}
          onDateChange={handleDateChange}
          questionnaireTitle={questionnaireTitle || ""}
          handleQuestionnaireChange={handleQuestionnaireChange}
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
              <div className="flex min-h-0 flex-1 flex-col pt-3 pb-[env(safe-area-inset-bottom)]">
                <LeftPanel
                  encounterId={encounterId}
                  patientId={patientId}
                  canAccess={canAccess}
                  responseId={responseId}
                  questionnaireSlug={questionnaireSlug}
                  authorRoleId={role}
                  onAuthorRoleChange={handleAuthorRoleChange}
                  createdDateAfter={created_date_after}
                  createdDateBefore={created_date_before}
                  onDateChange={handleDateChange}
                  questionnaireTitle={questionnaireTitle || ""}
                  handleQuestionnaireChange={handleQuestionnaireChange}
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
                        showTitle={!questionnaireSlug}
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
