import { useFormRenderer } from "@/components/QuestionnaireV2/form/FormContext";
import { flattenQuestions } from "@/components/QuestionnaireV2/shared/questionTree";

/**
 * Whether a question's add picker opens by itself: only while filling a form
 * whose sole answerable question is this one (a diagnosis or a medication
 * form, opened or added with Add questionnaire). Inside a larger form the
 * clinician may start elsewhere.
 */
export function useAutoOpenAdd(questionId: string) {
  const { mode, inert, frozen, questionnaire } = useFormRenderer();
  const answerable = flattenQuestions(questionnaire.questions).filter(
    ({ question }) =>
      question.type !== "group" &&
      question.type !== "display" &&
      !question.read_only,
  );
  const soleQuestion =
    answerable.length === 1 && answerable[0].question.id === questionId;
  return mode === "fill" && !inert && !frozen && soleQuestion;
}
