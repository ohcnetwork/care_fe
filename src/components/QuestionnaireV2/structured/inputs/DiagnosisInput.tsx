import { DiagnosisQuestion } from "@/components/Questionnaire/QuestionTypes/DiagnosisQuestion";

import { useFormRenderer } from "@/components/QuestionnaireV2/form/FormContext";
import { flattenQuestions } from "@/components/QuestionnaireV2/shared/questionTree";
import { useLegacyResponseCallback } from "@/components/QuestionnaireV2/structured/definitions/adapt";
import type { StructuredInputProps } from "@/components/QuestionnaireV2/structured/types";

export function DiagnosisInput(props: StructuredInputProps) {
  const updateResponse = useLegacyResponseCallback(props.onChange);
  const { mode, inert, frozen, questionnaire } = useFormRenderer();
  if (!props.patientId || !props.encounterId) return null;
  // Adding a diagnosis is the next step only in a diagnosis form: one whose
  // sole answerable question is this, opened or added with Add
  // questionnaire. Inside a larger form the clinician may start elsewhere.
  const answerable = flattenQuestions(questionnaire.questions).filter(
    ({ question }) =>
      question.type !== "group" &&
      question.type !== "display" &&
      !question.read_only,
  );
  const diagnosisForm =
    answerable.length === 1 && answerable[0].question.id === props.question.id;
  return (
    <DiagnosisQuestion
      patientId={props.patientId}
      encounterId={props.encounterId}
      question={props.question}
      questionnaireResponse={props.response}
      updateQuestionnaireResponseCB={updateResponse}
      initializeQuestionnaireResponseCB={props.onInitializeResponse}
      disabled={props.disabled}
      autoOpenAdd={mode === "fill" && !inert && !frozen && diagnosisForm}
    />
  );
}
