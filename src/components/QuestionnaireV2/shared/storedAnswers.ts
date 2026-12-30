import type { Code } from "@/types/base/code/code";
import type { ResponseValue } from "@/types/questionnaire/form";
import type { Question } from "@/types/questionnaire/question";

/**
 * One answer as the response APIs store it (`fill/submit/serializeValues.ts`
 * wrote it): scalar values as strings, a coded option as its coding alone,
 * empty fields possibly omitted, non-repeating groups flattened.
 */
export interface StoredAnswer {
  question_id: string;
  values?: readonly StoredAnswerValue[];
  note?: string | null;
  body_site?: Code | null;
  method?: Code | null;
  /** When the answer was taken, if the form recorded it. */
  taken_at?: string | null;
  sub_results?: readonly (readonly StoredAnswer[])[];
}

export interface StoredAnswerIndex<T extends StoredAnswer = StoredAnswer> {
  all: readonly T[];
  byId: ReadonlyMap<string, T>;
}

/** Index one saved response or repeating row. The generic views use the
 * first matching answer. Keep the full list for plugin field binding. */
export function indexStoredAnswers<T extends StoredAnswer>(
  answers: readonly T[],
): StoredAnswerIndex<T> {
  const byId = new Map<string, T>();
  for (const answer of answers) {
    const id = answer.question_id;
    if (!byId.has(id)) byId.set(id, answer);
  }
  return { all: answers, byId };
}

export interface StoredAnswerValue {
  value?: unknown;
  coding?: Code | null;
  unit?: Code | null;
}

/** A bare calendar day parses as UTC midnight; pin it to local time. */
function localDate(text: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? `${text}T00:00:00` : text;
}

/** The submit stores HH:mm:ss; the time input writes HH:mm. */
const WHOLE_MINUTE = /^(\d{2}:\d{2}):00$/;

function sameCode(a: Code | null | undefined, b: Code | null | undefined) {
  return !!a && !!b && a.system === b.system && a.code === b.code;
}

/** A stored value as the entry the question's input writes. */
export function restoreStoredValue(
  question: Question,
  entry: StoredAnswerValue,
): ResponseValue {
  const codes = {
    coding: entry.coding ?? undefined,
    unit: entry.unit ?? undefined,
  };
  const raw = entry.value;
  const text = typeof raw === "string" ? raw : undefined;
  const empty = raw == null || raw === "";
  switch (question.type) {
    case "boolean":
      return {
        ...codes,
        type: "boolean",
        value:
          raw === true || raw === "true" || raw === "1"
            ? true
            : raw === false || raw === "false" || raw === "0"
              ? false
              : undefined,
      };
    case "integer":
    case "decimal":
    case "quantity": {
      const number =
        !empty && (typeof raw === "string" || typeof raw === "number")
          ? Number(raw)
          : NaN;
      return {
        ...codes,
        type: question.type === "quantity" ? "quantity" : "number",
        value: Number.isFinite(number) ? number : undefined,
      };
    }
    case "date":
    case "dateTime": {
      const date =
        raw instanceof Date
          ? raw
          : text
            ? new Date(question.type === "date" ? localDate(text) : text)
            : undefined;
      return {
        ...codes,
        type: question.type,
        value: date && !isNaN(date.getTime()) ? date : undefined,
      };
    }
    case "time":
      return {
        ...codes,
        type: "time",
        value: text?.replace(WHOLE_MINUTE, "$1"),
      };
    case "choice": {
      // The fixed-choice input selects by option value, which a coded
      // option's stored answer does not carry.
      const option = question.answer_option?.find(
        (candidate) =>
          (text !== undefined && candidate.value === text) ||
          sameCode(candidate.code, entry.coding),
      );
      if (option) {
        return {
          type: "string",
          value: option.value,
          coding: option.code ?? undefined,
        };
      }
      return {
        ...codes,
        type: "string",
        value: text ?? entry.coding?.display,
      };
    }
    default:
      return { ...codes, type: "string", value: text };
  }
}
