import { DiagnosisQuestion } from "@/components/Questionnaire/QuestionTypes/DiagnosisQuestion";

import { useFormRenderer } from "@/components/QuestionnaireV2/form/FormContext";
import { findFirstQuestion } from "@/components/QuestionnaireV2/shared/questionTree";
import { useLegacyResponseCallback } from "@/components/QuestionnaireV2/structured/definitions/adapt";
import type { StructuredInputProps } from "@/components/QuestionnaireV2/structured/types";

export function DiagnosisInput(props: StructuredInputProps) {
  const updateResponse = useLegacyResponseCallback(props.onChange);
  const { mode, inert, frozen, questionnaire } = useFormRenderer();
  if (!props.patientId || !props.encounterId) return null;
  // Adding a diagnosis is the next step when it leads a form being filled
  // (opened on its own or added with Add questionnaire).
  const leadsForm =
    findFirstQuestion(
      questionnaire.questions,
      (question) =>
        question.type !== "group" &&
        question.type !== "display" &&
        !question.read_only,
    )?.id === props.question.id;
  return (
    <DiagnosisQuestion
      patientId={props.patientId}
      encounterId={props.encounterId}
      question={props.question}
      questionnaireResponse={props.response}
      updateQuestionnaireResponseCB={updateResponse}
      initializeQuestionnaireResponseCB={props.onInitializeResponse}
      disabled={props.disabled}
      autoOpenAdd={mode === "fill" && !inert && !frozen && leadsForm}
    />
  );
}
