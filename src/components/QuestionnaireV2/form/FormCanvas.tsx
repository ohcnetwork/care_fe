import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import {
  useHasCircularConditions,
  useHasVisibleTopLevelQuestions,
} from "@/components/QuestionnaireV2/form/engine/store";
import { countLeafQuestions } from "@/components/QuestionnaireV2/shared/questionTree";
import { Alert, AlertDescription } from "@/components/ui/alert";

import type { QuestionnaireResponse } from "@/types/questionnaire/form";
import type { QuestionnaireRead } from "@/types/questionnaire/questionnaire";

import { FormChrome, FormChromeProvider, useFormChrome } from "./chrome";
import { QuestionnaireFormProvider, useFormRenderer } from "./FormContext";
import { QuestionBlock } from "./QuestionBlock";
import type { FormMode, RendererSubject } from "./types";

const EMPTY_CHROME: FormChrome = {};

export interface CanvasSlots {
  /** Replaces the default "no questions" text. */
  emptyState?: React.ReactNode;
  hideHeader?: boolean;
  /** Right-aligned hint next to the header. */
  headerHint?: React.ReactNode;
  /** Controls at the right end of the title line (the fill page's Copy Last). */
  headerActions?: React.ReactNode;
  className?: string;
}

export interface QuestionnaireFormRendererProps extends CanvasSlots {
  questionnaire: QuestionnaireRead;
  mode: FormMode;
  subject?: RendererSubject;
  /** Builder edit canvas: render enable_when-hidden questions too. */
  revealHidden?: boolean;
  /** Builder edit canvas: inputs visible but non-interactive. */
  inert?: boolean;
  initialResponses?: Record<string, QuestionnaireResponse>;
  chrome?: FormChrome;
}

/** The whole questionnaire on one scroll, live against a per-instance store. */
export function QuestionnaireFormRenderer({
  questionnaire,
  mode,
  subject,
  revealHidden,
  inert,
  initialResponses,
  chrome = EMPTY_CHROME,
  emptyState,
  hideHeader,
  headerHint,
  className,
}: QuestionnaireFormRendererProps) {
  return (
    <QuestionnaireFormProvider
      questionnaire={questionnaire}
      mode={mode}
      subject={subject}
      revealHidden={revealHidden}
      inert={inert}
      initialResponses={initialResponses}
    >
      <FormChromeProvider chrome={chrome}>
        <CanvasBody
          emptyState={emptyState}
          hideHeader={hideHeader}
          headerHint={headerHint}
          className={className}
        />
      </FormChromeProvider>
    </QuestionnaireFormProvider>
  );
}

/** The canvas body for hosts that mount `QuestionnaireFormProvider` themselves. */
export function QuestionnaireFormCanvas({
  chrome = EMPTY_CHROME,
  emptyState,
  hideHeader,
  headerHint,
  headerActions,
  className,
}: CanvasSlots & { chrome?: FormChrome }) {
  return (
    <FormChromeProvider chrome={chrome}>
      <CanvasBody
        emptyState={emptyState}
        hideHeader={hideHeader}
        headerHint={headerHint}
        headerActions={headerActions}
        className={className}
      />
    </FormChromeProvider>
  );
}

function CanvasBody({
  emptyState,
  hideHeader,
  headerHint,
  headerActions,
  className,
}: CanvasSlots) {
  const { t } = useTranslation();
  const { questionnaire, revealHidden } = useFormRenderer();
  const { AppendZone } = useFormChrome();
  const hasVisibleQuestions = useHasVisibleTopLevelQuestions();
  const hasCircularConditions = useHasCircularConditions();
  const questions = questionnaire.questions;

  const sectionCount = questions.filter(
    (question) => question.type === "group",
  ).length;
  const countLine = [
    sectionCount > 0 && t("n_sections", { count: sectionCount }),
    t("n_questions", { count: countLeafQuestions(questions) }),
  ]
    .filter(Boolean)
    .join(" · ");

  const header = (
    <>
      {hasCircularConditions && (
        <Alert variant="destructive" className="mb-4">
          <AlertDescription>
            {t("questionnaire_circular_conditions")}
          </AlertDescription>
        </Alert>
      )}
      {!hideHeader && (
        <div className="flex items-baseline justify-between gap-3 pb-4">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-start justify-between gap-3">
              <h2 className="text-lg font-semibold tracking-tight text-gray-900">
                {questionnaire.title}
              </h2>

              {headerActions && (
                <div className="-my-1 shrink-0">{headerActions}</div>
              )}
            </div>
            {questionnaire.description && (
              <p className="text-sm text-gray-500">
                {questionnaire.description}
              </p>
            )}
            {questions.length > 0 && (
              <p className="text-xs text-gray-400">{countLine}</p>
            )}
          </div>
          {headerHint && (
            <div className="shrink-0 text-xs text-gray-400">{headerHint}</div>
          )}
        </div>
      )}
    </>
  );

  if (questions.length === 0) {
    return (
      <div className={cn("mx-auto w-full max-w-3xl", className)}>
        {header}
        {emptyState ?? (
          <div className="rounded-lg bg-white p-8 text-center text-sm text-gray-500">
            {t("no_questions_added_yet")}
          </div>
        )}
      </div>
    );
  }

  if (!revealHidden && !hasVisibleQuestions) {
    return (
      <div className={cn("mx-auto w-full max-w-3xl", className)}>
        {header}
        <div className="p-8 text-center text-sm text-gray-500">
          {t("no_visible_questions")}
        </div>
      </div>
    );
  }

  return (
    <div className={cn("mx-auto w-full max-w-3xl", className)}>
      {header}
      <div className="space-y-4 pb-4">
        {questions.map((question, index) => (
          <QuestionBlock
            key={question.id}
            question={question}
            parentId={null}
            index={index}
            siblingCount={questions.length}
            depth={0}
          />
        ))}
        {AppendZone && <AppendZone parentId={null} />}
      </div>
    </div>
  );
}
