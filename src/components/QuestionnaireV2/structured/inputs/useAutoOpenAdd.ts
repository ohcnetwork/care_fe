import { useFormRenderer } from "@/components/QuestionnaireV2/form/FormContext";
import { flattenQuestions } from "@/components/QuestionnaireV2/shared/questionTree";

/**
 * Whether a list question (Diagnosis, Symptom, Medication Request) should
 * open its add picker by itself: while a form is being filled, and only when
 * this is the form's sole answerable question, as in a diagnosis or a
 * medication form opened or added with Add questionnaire. Inside a larger
 * form the clinician may start elsewhere.
 */
export function useAutoOpenAdd(questionId: string) {
  const { mode, inert, frozen, questionnaire } = useFormRenderer();
  if (mode !== "fill" || inert || frozen) return false;
  const answerable = flattenQuestions(questionnaire.questions).filter(
    ({ question }) =>
      question.type !== "group" &&
      question.type !== "display" &&
      !question.read_only,
  );
  return answerable.length === 1 && answerable[0].question.id === questionId;
}
