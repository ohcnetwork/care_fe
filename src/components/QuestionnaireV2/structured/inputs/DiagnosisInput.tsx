import { DiagnosisQuestion } from "@/components/Questionnaire/QuestionTypes/DiagnosisQuestion";

import { useLegacyResponseCallback } from "@/components/QuestionnaireV2/structured/definitions/adapt";
import type { StructuredInputProps } from "@/components/QuestionnaireV2/structured/types";

import { useAutoOpenAdd } from "./useAutoOpenAdd";

export function DiagnosisInput(props: StructuredInputProps) {
  const updateResponse = useLegacyResponseCallback(props.onChange);
  const autoOpenAdd = useAutoOpenAdd(props.question.id);
  if (!props.patientId || !props.encounterId) return null;
  return (
    <DiagnosisQuestion
      patientId={props.patientId}
      encounterId={props.encounterId}
      question={props.question}
      questionnaireResponse={props.response}
      updateQuestionnaireResponseCB={updateResponse}
      initializeQuestionnaireResponseCB={props.onInitializeResponse}
      disabled={props.disabled}
      autoOpenAdd={autoOpenAdd}
    />
  );
}
