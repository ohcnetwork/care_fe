import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, X } from "lucide-react";
import { useId } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { ButtonGroup } from "@/components/ui/button-group";
import {
  fieldTriggerLayout,
  fieldTriggerSurface,
  triggerFocus,
} from "@/components/ui/field-trigger-styles";
import { Label } from "@/components/ui/label";

import { QuestionnaireSearch } from "@/components/Questionnaire/QuestionnaireSearch";

import query from "@/Utils/request/query";
import { HTTPError } from "@/Utils/request/types";
import questionnaireApi from "@/types/questionnaire/questionnaireApi";

export interface ResponsesForm {
  id: string;
  slug: string;
}

interface ResponsesFormPickerProps {
  questionnaireId?: string;
  slug?: string;
  /** Unset for instance workspaces, which offer only instance forms. */
  facilityId?: string;
  disabled?: boolean;
  onChange: (form?: ResponsesForm) => void;
}

export function ResponsesFormPicker({
  questionnaireId,
  slug,
  facilityId,
  disabled = false,
  onChange,
}: ResponsesFormPickerProps) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const form = useQuery({
    queryKey: ["questionnaire", "workspace-form", questionnaireId],
    queryFn: query(questionnaireApi.get, {
      pathParams: { id: questionnaireId ?? "" },
      silent: true,
    }),
    enabled: !!questionnaireId,
    retry: false,
  });
  const notFound = form.error instanceof HTTPError && form.error.status === 404;
  const savedSlug = slug?.trim();
  // A slug alone is not a picked form, so it is labelled as one.
  const slugLabel = savedSlug
    ? t("workspace_widget_form_slug_value", { slug: savedSlug })
    : undefined;
  const displayText = questionnaireId
    ? (form.data?.title ??
      slugLabel ??
      (form.isError ? questionnaireId : t("loading")))
    : slugLabel;
  const clearVisible = !!displayText && !disabled;

  return (
    <div className="min-w-0 space-y-1.5">
      <Label htmlFor={id}>{t("workspace_widget_form")}</Label>
      <ButtonGroup className="w-full min-w-0">
        <QuestionnaireSearch
          subjectType="encounter"
          facilityId={facilityId}
          instanceOnly={!facilityId}
          disabled={disabled}
          onSelect={(selected) => {
            // The picker already has the form, so its title shows at once.
            queryClient.setQueryData(
              ["questionnaire", "workspace-form", selected.id],
              selected,
            );
            onChange({ id: selected.id, slug: selected.slug });
          }}
          trigger={
            <button
              id={id}
              type="button"
              role="combobox"
              disabled={disabled}
              title={displayText}
              className={cn(
                fieldTriggerLayout,
                fieldTriggerSurface,
                triggerFocus,
                "min-w-0 flex-1 justify-between font-normal",
              )}
            >
              <span
                className={cn(
                  "w-0 min-w-0 flex-1 truncate text-left",
                  !displayText && "text-placeholder-foreground",
                )}
              >
                {displayText ?? t("workspace_widget_form_any")}
              </span>
              {!clearVisible && (
                <ChevronDown
                  aria-hidden="true"
                  className="size-4 shrink-0 text-muted-foreground"
                />
              )}
            </button>
          }
        />
        {clearVisible && (
          <button
            type="button"
            aria-label={t("clear")}
            className={cn(
              fieldTriggerSurface,
              triggerFocus,
              "inline-flex size-12 shrink-0 items-center justify-center md:size-10",
            )}
            onClick={() => onChange(undefined)}
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        )}
      </ButtonGroup>
      {notFound && (
        <p role="alert" className="text-xs text-destructive">
          {t("workspace_widget_form_not_found")}
        </p>
      )}
      {!questionnaireId && savedSlug && (
        <p className="text-xs text-soft-foreground">
          {t("workspace_widget_form_slug_only", { slug: savedSlug })}
        </p>
      )}
      <p className="text-xs text-soft-foreground">
        {t("workspace_widget_form_hint")}
      </p>
    </div>
  );
}
