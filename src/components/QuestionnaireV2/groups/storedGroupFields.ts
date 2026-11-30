import {
  restoreStoredValue,
  type StoredAnswer,
} from "@/components/QuestionnaireV2/shared/storedAnswers";

import type { Question } from "@/types/questionnaire/question";

import type { GroupField } from "./registry";

/** Bind only the saved schema, with no defaults or fields from a newer plugin. */
export function storedGroupFields(
  questions: Readonly<Record<string, Question | null>>,
  answers: readonly StoredAnswer[],
): Record<string, GroupField | null> {
  const byId = new Map(answers.map((answer) => [answer.question_id, answer]));
  return Object.fromEntries(
    Object.entries(questions).map(([key, question]) => {
      if (!question) return [key, null];
      const answer = byId.get(question.id);
      return [
        key,
        {
          question,
          response: {
            question_id: question.id,
            link_id: question.link_id,
            structured_type: null,
            values:
              answer?.values?.map((entry) =>
                restoreStoredValue(question, entry),
              ) ?? [],
            note: answer?.note ?? undefined,
          },
          disabled: true,
          hidden: false,
          errors: [],
        },
      ];
    }),
  );
}
