import { memo, useId, useState } from "react";

import { cn } from "@/lib/utils";

import { sanitizeStylingClasses } from "@/components/QuestionnaireV2/form/engine/sanitizeStylingClasses";
import {
  useQuestionEnabled,
  useQuestionErrors,
} from "@/components/QuestionnaireV2/form/engine/store";

import { QuestionHeaderSlotContext } from "@/components/Questionnaire/QuestionHeaderAction";

import type { Question } from "@/types/questionnaire/question";

import { RegisteredGroupSlot } from "@/components/QuestionnaireV2/groups/RegisteredGroupSlot";
import { CardHandle } from "./CardHandle";
import { useFormChrome } from "./chrome";
import { useResponseScope } from "./engine/responseScope";
import { useFormRenderer } from "./FormContext";
import { QuestionAnswerInput } from "./QuestionAnswerInput";
import { RepeatingGroup } from "./RepeatingGroup";
import { SectionCard } from "./SectionCard";

export interface QuestionBlockProps {
  question: Question;
  parentId: string | null;
  index: number;
  siblingCount: number;
  depth: number;
}

/** One node of the questionnaire tree on the one-scroll canvas. */
export const QuestionBlock = memo(function QuestionBlock(
  props: QuestionBlockProps,
) {
  const { question, depth } = props;
  const { mode, revealHidden, frozen } = useFormRenderer();
  const { QuestionShell } = useFormChrome();
  const enabled = useQuestionEnabled(question);

  const hiddenByLogic = !enabled && question.disabled_display !== "protected";
  if (hiddenByLogic && !revealHidden) return null;

  // `locked` is persistent; `frozen` lasts one submit and must never decide
  // whether a control renders.
  const locked = mode === "readonly" || question.read_only === true || !enabled;
  const effectiveDisabled = locked || frozen;

  const wrap = (children: React.ReactNode) =>
    QuestionShell ? (
      <QuestionShell {...props} hiddenByLogic={hiddenByLogic}>
        {children}
      </QuestionShell>
    ) : (
      children
    );

  if (question.type === "group") {
    const Group = question.structured_type
      ? RegisteredGroupSlot
      : question.repeats
        ? RepeatingGroup
        : SectionCard;
    return wrap(
      <Group question={question} depth={depth} disabled={effectiveDisabled} />,
    );
  }

  return wrap(
    <LeafBlock
      question={question}
      depth={depth}
      effectiveDisabled={effectiveDisabled}
      locked={locked}
    />,
  );
});

function LeafBlock({
  question,
  depth,
  effectiveDisabled,
  locked,
}: {
  question: Question;
  depth: number;
  effectiveDisabled: boolean;
  locked: boolean;
}) {
  const { inert, idSuffix } = useFormRenderer();
  const path = useResponseScope();
  const { QuestionAnnotation } = useFormChrome();
  const errors = useQuestionErrors(question.id);
  const errorsId = useId();
  const errorId = errors.length > 0 ? errorsId : undefined;
  const rowSuffix = path.length
    ? `-row-${path.map((entry) => entry.rowIndex).join("-")}`
    : "";
  const suffix = rowSuffix + idSuffix;
  const inputId = `question-input-${question.id}${suffix}`;
  const labelId = `question-label-${question.id}${suffix}`;
  const [headerSlot, setHeaderSlot] = useState<HTMLDivElement | null>(null);

  const containerClassName = cn(
    "space-y-1.5",
    // --card-inset is the card's padding, for content that reaches its edges
    // (StickyAddBar). A nested question has no card, so it leaves it unset.
    depth <= 1 &&
      "relative rounded-lg border border-border bg-soft-background p-(--card-inset) [--card-inset:--spacing(2)] md:[--card-inset:--spacing(3)]",
    sanitizeStylingClasses(question.styling_metadata?.containerClasses),
  );

  if (question.type === "display") {
    return (
      <div
        data-question-id={question.id}
        data-response-path={JSON.stringify(path)}
        className={containerClassName}
      >
        <div className="flex items-start gap-2">
          <p className="text-sm text-gray-800">{question.text}</p>
        </div>
        {question.description && (
          <p className="text-xs text-gray-500">{question.description}</p>
        )}
        {QuestionAnnotation && <QuestionAnnotation question={question} />}
      </div>
    );
  }

  return (
    <div
      data-question-id={question.id}
      data-response-path={JSON.stringify(path)}
      className={containerClassName}
    >
      {depth <= 1 && <CardHandle />}
      <div className="flex flex-wrap items-start gap-x-2 gap-y-4 px-2 pt-1.5">
        {depth > 1 && (
          <span
            aria-hidden
            className="mt-1 h-3.5 w-0.5 shrink-0 rounded-full bg-primary-600"
          />
        )}
        <label
          id={labelId}
          htmlFor={inputId}
          className={cn(
            "font-medium text-gray-900",
            depth <= 1 ? "text-base" : "text-sm",
          )}
        >
          {question.text}
        </label>
        {question.required && (
          <span aria-hidden className="text-red-500">
            *
          </span>
        )}
        {question.unit?.code && (
          <span className="text-sm text-gray-500">({question.unit.code})</span>
        )}
        {/* A question's header action (its history button) is put here.
            Pulled up to centre a desktop button on the title's first line
            (a taller touch button keeps clear of the card's top); it wraps
            below a title too long to share the row, and the row gap clears
            the pull. */}
        <div
          ref={setHeaderSlot}
          inert={inert || undefined}
          className={cn(
            "ms-auto flex shrink-0 items-center gap-2 empty:hidden",
            depth <= 1 ? "-mt-2" : "-mt-2.5",
          )}
        />
      </div>
      {question.description && (
        <p className={cn("text-xs text-gray-500", depth > 1 && "pl-2.5")}>
          {question.description}
        </p>
      )}
      {QuestionAnnotation && <QuestionAnnotation question={question} />}
      <div inert={inert || undefined}>
        <QuestionHeaderSlotContext.Provider value={headerSlot}>
          <QuestionAnswerInput
            question={question}
            disabled={effectiveDisabled}
            locked={locked}
            inputId={inputId}
            labelId={labelId}
            errorId={errorId}
          />
        </QuestionHeaderSlotContext.Provider>
      </div>
      {errors.length > 0 && (
        <div id={errorId} className="space-y-1">
          {errors.map((error, i) => (
            <p
              key={i}
              role="alert"
              className="text-sm text-red-600 break-words"
            >
              {error.msg ?? error.error}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
