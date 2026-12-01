import type { TFunction } from "i18next";
import assert from "node:assert/strict";
import { test } from "node:test";

import { buildQuestionnaireResponsePrintContent } from "@/components/Facility/ConsultationDetails/questionnaireResponsePrintData";
import {
  type QuestionnaireResponse,
  QuestionnaireResponseStatus,
} from "@/types/questionnaire/questionnaireResponse";

const t = ((key: string) => key) as TFunction;

const response = (answer: string, status: QuestionnaireResponseStatus) =>
  ({
    status,
    created_date: "2026-11-23T10:00:00Z",
    created_by: { first_name: "Test", last_name: "Nurse" },
    questionnaire: {
      title: "Pain log",
      questions: [{ id: "q1", type: "string", text: "Pain" }],
    },
    responses: [{ question_id: "q1", values: [{ value: answer }] }],
  }) as unknown as QuestionnaireResponse;

test("a printed form log leaves out entries marked entered in error", () => {
  const content = buildQuestionnaireResponsePrintContent({
    encounter: undefined,
    patient: undefined,
    questionnaire: undefined,
    responses: [
      response("mild", QuestionnaireResponseStatus.Completed),
      response("wrong patient", QuestionnaireResponseStatus.EnteredInError),
    ],
    t,
  });

  assert.deepEqual(
    content.responses.flatMap((entry) =>
      entry.blocks.flatMap((block) =>
        block.type === "question" ? block.answers : [],
      ),
    ),
    ["mild"],
  );
});
