import { Button } from "@/components/ui/button";
import { CheckCheck, Dot } from "lucide-react";
import { Fragment, useMemo } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { createQuestionLabeler } from "@/components/QuestionnaireV2/builder/actions/labels";
import {
  useAnsweredQuestionIds,
  useFormRenderer,
  useHiddenQuestionIds,
} from "@/components/QuestionnaireV2/form/FormContext";
import type { TreeItem } from "@/components/QuestionnaireV2/shared/questionTree";
import {
  buildQuestionTree,
  flattenQuestions,
} from "@/components/QuestionnaireV2/shared/questionTree";

import type { Question } from "@/types/questionnaire/question";

import { useFillOutlineNav } from "./FillOutlineOverlay";

/**
 * One form's rows inside the outline overlay panel at every authored depth,
 * with completion adornments and active state matching the canvas.
 * Rows stay mounted only while their question is visible.
 */
export function FillOutline({ ariaLabel }: { ariaLabel?: string }) {
  const { t } = useTranslation();
  const { questionnaire } = useFormRenderer();
  const hiddenIds = useHiddenQuestionIds();
  const answeredIds = useAnsweredQuestionIds();
  const { activeQuestionId, scrollToQuestion } = useFillOutlineNav();
  // Tree + label index depend only on the questionnaire; this component
  // re-renders on every answer and scroll-spy change.
  const { tree, labelOf } = useMemo(
    () => ({
      tree: buildQuestionTree(questionnaire.questions),
      labelOf: createQuestionLabeler(
        t,
        flattenQuestions(questionnaire.questions).map((item) => item.question),
      ),
    }),
    [questionnaire.questions, t],
  );

  const items = tree.filter((item) => !hiddenIds.has(item.question.id));

  const stateIcon = (question: Question) => {
    if (question.type === "group" || question.type === "display") return null;
    return answeredIds.has(question.id) ? (
      <CheckCheck className="size-4 shrink-0 text-primary-600" />
    ) : (
      <Dot className="size-4 shrink-0 text-gray-500" />
    );
  };

  const row = (item: TreeItem, indent: boolean) => {
    const active = activeQuestionId === item.question.id;
    return (
      <Button
        variant="ghost"
        key={item.question.id}
        type="button"
        aria-current={active ? "true" : undefined}
        // detail 0 = keyboard activation: move focus to the question too,
        // or Enter would scroll the canvas while leaving the user parked
        // inside the overlay.
        onClick={(event) =>
          scrollToQuestion(item.question.id, { focus: event.detail === 0 })
        }
        className={cn(
          "h-auto justify-start whitespace-normal",
          cn(
            "relative flex w-full items-center gap-2 rounded-lg py-1.5 pr-2 text-left text-sm",
            indent ? "min-h-9 px-3" : "min-h-10 pl-2",
            active
              ? "font-semibold text-indigo-600"
              : cn(
                  "font-medium hover:bg-gray-100",
                  indent ? "text-gray-700" : "text-gray-900",
                ),
          ),
        )}
      >
        <span
          className={cn(
            "min-w-0 flex-1",
            !item.question.text && "italic text-gray-400",
          )}
        >
          {labelOf(item.question)}
        </span>
        {/* Decorative completion cue — aria-hidden keeps row accessible
            names unchanged. */}
        <span aria-hidden className="flex shrink-0 items-center self-center">
          {stateIcon(item.question)}
        </span>
        {active && (
          <span
            aria-hidden
            className="absolute right-0 top-1/2 h-6 w-1 -translate-y-1/2 rounded-l-full bg-indigo-600"
          />
        )}
      </Button>
    );
  };

  const branch = (item: TreeItem, indent = false): React.ReactNode => {
    if (hiddenIds.has(item.question.id)) return null;
    const children = item.children.filter(
      (child) => !hiddenIds.has(child.question.id),
    );
    return (
      <Fragment key={item.question.id}>
        {row(item, indent)}
        {children.length > 0 && (
          <div className="ml-4 border-l border-gray-300 pl-2">
            {children.map((child) => branch(child, true))}
          </div>
        )}
      </Fragment>
    );
  };

  return (
    <nav aria-label={ariaLabel ?? t("questions")} className="w-full">
      {items.map((item) => (
        <div key={item.question.id} className="py-1">
          {branch(item)}
        </div>
      ))}
    </nav>
  );
}
