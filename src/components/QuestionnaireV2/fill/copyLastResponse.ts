import {
  errorsAtom,
  responsesAtom,
} from "@/components/QuestionnaireV2/form/engine/store";

import type { Code } from "@/types/base/code/code";
import type {
  QuestionnaireResponse,
  ResponseValue,
} from "@/types/questionnaire/form";
import type { Question } from "@/types/questionnaire/question";

import type { FormStore } from "./StoreRegistrar";
import { mergeDraftResponses } from "./draft/draftMerge";

/**
 * "Copy Last": turn the answers of the last submitted response of a
 * questionnaire into live fill responses.
 *
 * The server stores what the submit serializer sent
 * (`submit/serializeValues.ts`): untyped `{ value, unit, coding }` entries
 * with every value stringified, non-repeating groups flattened, and no
 * structured answers (those are separate resources, never part of the
 * response). The current question decides how each entry revives, and the
 * result goes through the same compatibility merge as a draft, so options
 * or units removed since that submission are not carried over.
 */

// Mirrors the backend's BOOLEAN_TRUE_STRINGS / BOOLEAN_FALSE_STRINGS.
const TRUE_STRINGS = new Set(["true", "on", "ok", "y", "yes", "1"]);
const FALSE_STRINGS = new Set(["false", "off", "n", "no", "0"]);
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asCode(value: unknown): Code | undefined {
  if (
    isRecord(value) &&
    typeof value.system === "string" &&
    typeof value.code === "string"
  ) {
    return value as unknown as Code;
  }
  return undefined;
}

function sameCode(a: Code | undefined, b: Code | undefined) {
  return !!a && !!b && a.system === b.system && a.code === b.code;
}

function parseNumber(raw: string | undefined): number | undefined {
  if (raw === undefined || raw.trim() === "") return undefined;
  const value = Number(raw);
  return Number.isFinite(value) ? value : undefined;
}

function parseDate(raw: string | undefined): Date | undefined {
  if (!raw) return undefined;
  // A date-only string parses as UTC midnight, which can show the previous
  // day. The date picker stores local midnight.
  const date = new Date(DATE_ONLY.test(raw) ? `${raw}T00:00:00` : raw);
  return isNaN(date.getTime()) ? undefined : date;
}

/** One stored entry as the value the question's input writes, or undefined
 *  when it cannot be read as an answer to the current question. */
function reviveValue(
  question: Question,
  stored: Record<string, unknown>,
): ResponseValue | undefined {
  const raw =
    stored.value === undefined || stored.value === null
      ? undefined
      : String(stored.value);
  const coding = asCode(stored.coding);
  const unit = asCode(stored.unit);

  switch (question.type) {
    case "string":
    case "text":
    case "url":
      return raw ? { type: "string", value: raw } : undefined;

    case "boolean": {
      const normalized = raw?.trim().toLowerCase() ?? "";
      if (TRUE_STRINGS.has(normalized)) return { type: "boolean", value: true };
      if (FALSE_STRINGS.has(normalized))
        return { type: "boolean", value: false };
      return undefined;
    }

    case "integer":
    case "decimal": {
      const value = parseNumber(raw);
      return value === undefined ? undefined : { type: "number", value };
    }

    case "quantity": {
      const value = parseNumber(raw);
      return value === undefined
        ? undefined
        : { type: "quantity", value, unit, coding };
    }

    case "date": {
      const value = parseDate(raw);
      return value ? { type: "date", value } : undefined;
    }

    case "dateTime": {
      const value = parseDate(raw);
      return value ? { type: "dateTime", value } : undefined;
    }

    case "time": {
      // Stored as HH:mm:ss; the time input writes HH:mm.
      const match = raw ? TIME.exec(raw.trim()) : null;
      if (!match) return undefined;
      const [, hours, minutes, seconds] = match;
      return {
        type: "time",
        value:
          seconds && seconds !== "00"
            ? `${hours}:${minutes}:${seconds}`
            : `${hours}:${minutes}`,
      };
    }

    case "choice": {
      const options = question.answer_option;
      if (options?.length) {
        // A coded option is stored as its coding alone.
        const option =
          (raw !== undefined &&
            options.find((candidate) => candidate.value === raw)) ||
          options.find((candidate) => sameCode(candidate.code, coding));
        // An option that no longer exists passes through, so the merge
        // drops it as `option_removed`.
        return option
          ? {
              type: "string",
              value: option.value,
              coding: option.code ?? undefined,
            }
          : { type: "string", value: raw, coding };
      }
      if (coding) return { type: "string", value: coding.display, coding };
      // A value-set choice shows only a coded answer.
      if (question.answer_value_set || !raw) return undefined;
      return { type: "string", value: raw };
    }

    default:
      return undefined;
  }
}

function hasStoredContent(item: Record<string, unknown>): boolean {
  if (typeof item.note === "string" && item.note.trim()) return true;
  if (Array.isArray(item.sub_results) && item.sub_results.length) return true;
  return (
    Array.isArray(item.values) &&
    item.values.some(
      (entry) =>
        isRecord(entry) &&
        ((entry.value !== undefined &&
          entry.value !== null &&
          entry.value !== "") ||
          !!asCode(entry.coding)),
    )
  );
}

/** Answerable questions by id: plain questions and repeating groups.
 *  Non-repeating groups are flattened, as the stored results are. */
function indexQuestions(
  questions: Question[],
  index = new Map<string, Question>(),
) {
  for (const question of questions) {
    if (question.type === "group" && !question.repeats) {
      indexQuestions(question.questions ?? [], index);
    } else {
      index.set(question.id, question);
    }
  }
  return index;
}

function reviveResults(
  questions: Question[],
  stored: unknown[],
): Record<string, QuestionnaireResponse> {
  const byId = indexQuestions(questions);
  const responses: Record<string, QuestionnaireResponse> = {};

  for (const item of stored) {
    if (!isRecord(item) || typeof item.question_id !== "string") continue;
    const question = byId.get(item.question_id);
    if (!question || responses[question.id]) continue;
    const note =
      typeof item.note === "string" && item.note ? item.note : undefined;

    if (question.type === "group") {
      if (!Array.isArray(item.sub_results)) continue;
      const rows = item.sub_results
        .filter(Array.isArray)
        .map((row) =>
          Object.values(reviveResults(question.questions ?? [], row)),
        )
        .filter((row) => row.length > 0);
      if (!rows.length) continue;
      responses[question.id] = {
        question_id: question.id,
        link_id: question.link_id,
        structured_type: null,
        values: [],
        sub_results: rows,
        ...(note && { note }),
      };
      continue;
    }

    if (
      question.type === "structured" ||
      question.type === "display" ||
      question.structured_type
    ) {
      continue;
    }

    const values = (Array.isArray(item.values) ? item.values : [])
      .filter(isRecord)
      .map((entry) => reviveValue(question, entry))
      .filter((entry): entry is ResponseValue => entry !== undefined);
    if (!values.length && !note) continue;

    const bodySite = asCode(item.body_site);
    const method = asCode(item.method);
    responses[question.id] = {
      question_id: question.id,
      link_id: question.link_id,
      structured_type: null,
      values: question.repeats ? values : values.slice(0, 1),
      ...(note && { note }),
      ...(bodySite && { body_site: bodySite }),
      ...(method && { method }),
    };
  }

  return responses;
}

export interface CopiedResponses {
  /** Responses to write over the live ones, keyed by question id. */
  responses: Record<string, QuestionnaireResponse>;
  /** Answered questions of the last response that could not be copied:
   *  removed from the questionnaire, retyped, or with options removed. */
  skipped: number;
}

/** Answers of a stored response (`responses` as the API returns it) that
 *  still fit the current questionnaire. */
export function copyableResponses(
  questions: Question[],
  stored: unknown,
): CopiedResponses {
  const storedItems = Array.isArray(stored) ? stored : [];
  const revived = reviveResults(questions, storedItems);
  const { responses: merged, dropped } = mergeDraftResponses(
    questions,
    revived,
  );
  const droppedIds = new Set(dropped.map((answer) => answer.questionId));

  const responses: Record<string, QuestionnaireResponse> = {};
  for (const id of Object.keys(revived)) {
    const response = merged[id];
    const answered =
      !!response?.note ||
      !!response?.sub_results?.length ||
      !!response?.values.length;
    if (answered) responses[id] = response;
  }

  const answeredCount = storedItems.filter(
    (item) => isRecord(item) && hasStoredContent(item),
  ).length;
  const partial = Object.keys(responses).filter((id) =>
    droppedIds.has(id),
  ).length;
  return {
    responses,
    skipped:
      Math.max(0, answeredCount - Object.keys(responses).length) + partial,
  };
}

/**
 * Write copied responses over the live ones. Questions the last response
 * did not answer, and every structured question, keep what they have.
 * Validation errors on the overwritten questions (and their repeat rows)
 * are cleared, as an edit clears them.
 */
export function applyCopiedResponses(
  store: FormStore,
  copied: Record<string, QuestionnaireResponse>,
) {
  const ids = new Set(Object.keys(copied));
  store.set(responsesAtom, { ...store.get(responsesAtom), ...copied });
  store.set(errorsAtom, (errors) =>
    errors.filter(
      (error) =>
        !ids.has(error.question_id) &&
        !ids.has(error.response_path?.[0]?.questionId ?? ""),
    ),
  );
}
