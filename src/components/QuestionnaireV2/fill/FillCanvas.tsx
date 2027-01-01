import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import { QuestionnaireFormCanvas } from "@/components/QuestionnaireV2/form/FormCanvas";
import { useFormRenderer } from "@/components/QuestionnaireV2/form/FormContext";
import type { QuestionShellProps } from "@/components/QuestionnaireV2/form/chrome";
import { findFirstQuestion } from "@/components/QuestionnaireV2/shared/questionTree";

import type { Question } from "@/types/questionnaire/question";

/**
 * Every question shares the canvas width (wider for the tables, below).
 * Nested structured sections span their group's grid columns so wide
 * controls are not squeezed into a cell; ordinary questions retain their
 * authored grid layout.
 */
function FillQuestionShell({ question, depth, children }: QuestionShellProps) {
  if (
    depth === 0 ||
    !findFirstQuestion([question], (item) => item.type === "structured")
  ) {
    return <>{children}</>;
  }
  return <div className="col-span-full min-w-0 w-full">{children}</div>;
}

const FILL_CHROME = { QuestionShell: FillQuestionShell };

/** Diagnosis, Symptom and medication requests are tables of six or seven
 *  fields per row, so a form with one widens on large screens; below xl it
 *  keeps the shared width and the table stacks its rows when it runs out of
 *  room. */
const WIDE_TYPES = new Set(["diagnosis", "symptom", "medication_request"]);
const isWideTable = (question: Question) =>
  question.type === "structured" &&
  WIDE_TYPES.has(question.structured_type ?? "");

export function FillCanvas({ headerActions }: { headerActions?: ReactNode }) {
  const { questionnaire } = useFormRenderer();
  const wide = !!findFirstQuestion(questionnaire.questions, isWideTable);
  return (
    <QuestionnaireFormCanvas
      chrome={FILL_CHROME}
      headerActions={headerActions}
      className={cn("max-w-5xl", wide && "xl:max-w-6xl 2xl:max-w-7xl")}
    />
  );
}
