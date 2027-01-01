import { AllergyQuestion } from "@/components/Questionnaire/QuestionTypes/AllergyQuestion";

import { useLegacyResponseCallback } from "@/components/QuestionnaireV2/structured/definitions/adapt";
import type { StructuredInputProps } from "@/components/QuestionnaireV2/structured/types";

import { useAutoOpenAdd } from "./useAutoOpenAdd";

export function AllergyIntoleranceInput(props: StructuredInputProps) {
  const updateResponse = useLegacyResponseCallback(props.onChange);
  const autoOpenAdd = useAutoOpenAdd(props.question.id);
  if (!props.patientId || !props.encounterId) return null; // `requires` gates rendering
  return (
    <AllergyQuestion
      patientId={props.patientId}
      encounterId={props.encounterId}
      questionnaireResponse={props.response}
      updateQuestionnaireResponseCB={updateResponse}
      initializeQuestionnaireResponseCB={props.onInitializeResponse}
      disabled={props.disabled}
      errors={props.errors}
      autoOpenAdd={autoOpenAdd}
    />
  );
}
