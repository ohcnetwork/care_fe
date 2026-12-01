import { useQuery } from "@tanstack/react-query";
import {
  Archive,
  ClipboardList,
  Eye,
  FileCheck,
  NotepadTextDashed,
  Plus,
  Search,
  Upload,
} from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { TableSkeleton } from "@/components/Common/SkeletonLoading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterSelect } from "@/components/ui/filter-select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

import { questionnaireKeys } from "@/components/QuestionnaireV2/queryKeys";
import { useCanWriteQuestionnaire } from "@/components/QuestionnaireV2/useCanWriteQuestionnaire";

import useFilters from "@/hooks/useFilters";
import { questionnaireListSearch } from "@/lib/router/search/admin";

import { HrefLink } from "@/lib/router/HrefLink";
import { navigate } from "@/lib/router/navigate";
import { cn } from "@/lib/utils";
import {
  QUESTIONNAIRE_STATUSES,
  QuestionStatus,
  QuestionnaireScope,
  SUBJECT_TYPES_FOR_CONTEXT,
} from "@/types/questionnaire/questionnaire";
import questionnaireApi from "@/types/questionnaire/questionnaireApi";
import query from "@/Utils/request/query";

import { ImportQuestionnaireDialog } from "./ImportQuestionnaireDialog";

const STATUS_TAB_ICONS: Record<QuestionStatus, React.ReactNode> = {
  active: <FileCheck className="size-4" />,
  draft: <NotepadTextDashed className="size-4" />,
  retired: <Archive className="size-4" />,
};

/** Tab order mirrors the canonical status array, so adding a status surfaces
 *  a tab (and a compile error here until it gets an icon). */
const STATUS_TABS = QUESTIONNAIRE_STATUSES.map((value) => ({
  value,
  icon: STATUS_TAB_ICONS[value],
}));

export function QuestionnaireListPage({
  scope,
}: {
  scope: QuestionnaireScope;
}) {
  const { t } = useTranslation();
  const [importOpen, setImportOpen] = useState(false);
  const { canWrite: canWriteQuestionnaire, isLoading: isPermissionLoading } =
    useCanWriteQuestionnaire(scope);
  const { qParams, updateQuery, Pagination, resultsPerPage } = useFilters({
    schema: questionnaireListSearch,
    limit: 15,
    defaultQueryParams: { status: "active" },
  });

  const { data: response, isLoading } = useQuery({
    queryKey: questionnaireKeys.list(scope, qParams),
    queryFn: query.debounced(questionnaireApi.list, {
      queryParams: {
        limit: resultsPerPage,
        offset: ((qParams.page || 1) - 1) * resultsPerPage,
        title: qParams.search,
        status: qParams.status,
        subject_type: qParams.subject_type,
        facility: scope.facilityId,
        auth_context: scope.authContext,
      },
    }),
  });

  const questionnaires = response?.results ?? [];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-gray-900">
          {t("questionnaire_other")}
        </h1>
        <p className="text-sm text-gray-500">
          {t("manage_and_view_questionnaires")}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <RadioGroup
          value={qParams.status}
          onValueChange={(status) => updateQuery({ status })}
          aria-label={t("status")}
          className="flex w-auto gap-0 rounded-md border border-gray-200 bg-gray-50 p-0.5"
        >
          {STATUS_TABS.map((tab) => (
            <Label
              key={tab.value}
              className={cn(
                "flex cursor-pointer items-center gap-1.5 rounded px-3 py-1.5 text-sm has-focus-visible:outline-2 has-focus-visible:outline-ring",
                qParams.status === tab.value
                  ? "border border-gray-200 bg-white font-medium text-gray-900 shadow-sm"
                  : "text-gray-500 hover:text-gray-700",
              )}
            >
              <RadioGroupItem value={tab.value} className="sr-only" />
              {tab.icon}
              {t(tab.value)}
            </Label>
          ))}
        </RadioGroup>

        <div className="relative w-full md:w-[300px]">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-gray-400" />
          <Input
            placeholder={t("search_questionnaires")}
            value={qParams.search || ""}
            onChange={(e) =>
              updateQuery({ search: e.target.value || undefined })
            }
            className="w-full pl-9"
          />
        </div>

        <FilterSelect
          value={qParams.subject_type || ""}
          onValueChange={(subject_type) => updateQuery({ subject_type })}
          options={SUBJECT_TYPES_FOR_CONTEXT[scope.authContext]}
          label={t("subject_type")}
          onClear={() => updateQuery({ subject_type: undefined })}
        />

        {canWriteQuestionnaire && (
          <div className="flex w-full flex-wrap gap-2 md:ml-auto md:w-auto">
            <Button variant="outline" onClick={() => setImportOpen(true)}>
              <Upload className="size-4" />
              {t("import_questionnaire")}
            </Button>
            <Button asChild>
              <HrefLink href={`${scope.basePath}/new`}>
                <Plus className="mr-2 size-4" />
                {t("create_questionnaire")}
              </HrefLink>
            </Button>
          </div>
        )}
      </div>

      {isLoading || isPermissionLoading ? (
        <TableSkeleton count={10} />
      ) : questionnaires.length === 0 ? (
        <EmptyState
          icon={<ClipboardList className="size-6 text-primary" />}
          title={t("no_questionnaires_found")}
          description={t("adjust_questionnaire_filters")}
          action={
            canWriteQuestionnaire ? (
              <Button asChild>
                <HrefLink href={`${scope.basePath}/new`}>
                  <Plus className="mr-2 size-4" />
                  {t("create_questionnaire")}
                </HrefLink>
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="hidden md:block">
          <Table className="table-fixed">
            <TableHeader>
              <TableRow>
                <TableHead className="w-2/6 bg-secondary">
                  {t("title")}
                </TableHead>
                <TableHead className="w-1/6 bg-secondary">
                  {t("subject_type")}
                </TableHead>
                <TableHead className="w-4/6 bg-secondary">
                  {t("description")}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {questionnaires.map((questionnaire) => (
                <TableRow
                  key={questionnaire.id}
                  role="link"
                  tabIndex={0}
                  className="group cursor-pointer focus-visible:bg-gray-100/50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-primary-500"
                  onClick={() =>
                    navigate({ href: `${scope.basePath}/${questionnaire.id}` })
                  }
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return;
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      navigate({
                        href: `${scope.basePath}/${questionnaire.id}`,
                      });
                    }
                  }}
                >
                  <TableCell className="truncate font-medium">
                    {questionnaire.title}
                  </TableCell>
                  <TableCell>
                    <Badge variant="secondary" className="font-normal">
                      {t(questionnaire.subject_type)}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-gray-500">
                    <div className="flex items-center justify-between gap-2">
                      <span className="min-w-0 flex-1 truncate">
                        {questionnaire.description}
                      </span>
                      <Button
                        variant="outline"
                        size="sm"
                        className="invisible shrink-0 group-hover:visible"
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate({
                            href: `${scope.basePath}/${questionnaire.id}`,
                          });
                        }}
                      >
                        <Eye className="mr-1 size-4" />
                        {t("see_details")}
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {/* Mobile cards */}
      {!isLoading && !isPermissionLoading && questionnaires.length > 0 && (
        <div className="grid gap-3 md:hidden">
          {questionnaires.map((questionnaire) => (
            <Button
              key={questionnaire.id}
              variant="outline"
              asChild
              className="h-auto block rounded-lg p-4 text-left whitespace-normal"
            >
              <HrefLink href={`${scope.basePath}/${questionnaire.id}`}>
                <p className="font-medium">{questionnaire.title}</p>
                <p className="mt-1 line-clamp-2 text-sm text-gray-500">
                  {questionnaire.description}
                </p>
                <Badge variant="secondary" className="mt-2 font-normal">
                  {t(questionnaire.subject_type)}
                </Badge>
              </HrefLink>
            </Button>
          ))}
        </div>
      )}
      {canWriteQuestionnaire && importOpen && (
        <ImportQuestionnaireDialog
          scope={scope}
          open
          onOpenChange={setImportOpen}
        />
      )}
      <div className="flex justify-center">
        <Pagination totalCount={response?.count || 0} />
      </div>
    </div>
  );
}
