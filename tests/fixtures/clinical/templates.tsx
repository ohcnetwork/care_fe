import { useCallback, useState } from "react";

import { MedicationRequestQuestion } from "@/components/Questionnaire/QuestionTypes/MedicationRequestQuestion";
import { PendingAnswerContext } from "@/components/QuestionnaireV2/form/pendingAnswers";
import useAuthUser from "@/hooks/useAuthUser";
import { parseMedicationStringToRequest } from "@/types/emr/medicationRequest/medicationRequest";
import type { ResponseValue } from "@/types/questionnaire/form";
import type { Question } from "@/types/questionnaire/question";

const question: Question = {
  id: "meds",
  link_id: "meds",
  text: "Medications",
  type: "structured",
  structured_type: "medication_request",
};

export default function Templates() {
  const user = useAuthUser();
  const [patient, setPatient] = useState("patient");
  const [row, setRow] = useState(1);
  const [lastWrite, setLastWrite] = useState<number>();
  const [pending, setPending] = useState(0);
  const registerPending = useCallback(() => {
    setPending((count) => count + 1);
    return () => setPending((count) => count - 1);
  }, []);
  const [values, setValues] = useState<ResponseValue[]>(() => [
    {
      type: "medication_request",
      value: [
        parseMedicationStringToRequest(user, {
          system: "test",
          code: "existing",
          display: "Original medication",
        }),
      ],
    },
  ]);
  const response = values[0];
  return (
    <PendingAnswerContext value={registerPending}>
      <button disabled={pending > 0}>Save</button>
      <button onClick={() => setRow(0)}>Remove earlier row</button>
      <button onClick={() => setPatient("another")}>Change patient</button>
      <output aria-label="Last row updated">{lastWrite}</output>
      <MedicationRequestQuestion
        patientId={patient}
        encounterId="encounter"
        question={question}
        questionnaireSlug="medication_request"
        questionnaireResponse={{
          question_id: question.id,
          link_id: question.link_id,
          structured_type: "medication_request",
          values,
        }}
        updateQuestionnaireResponseCB={(next) => {
          setLastWrite(row);
          setValues(next);
        }}
      />
      <output aria-label="Medication identifiers">
        {response.type === "medication_request" &&
          JSON.stringify(
            response.value?.map(
              (med) => med.requested_product ?? med.medication?.code,
            ),
          )}
      </output>
    </PendingAnswerContext>
  );
}
