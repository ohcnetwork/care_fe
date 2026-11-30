import { entryIsAnswered } from "@/components/QuestionnaireV2/form/engine/inputs/answeredEntry";
import {
  errorsAtom,
  responsesAtom,
  structuredRenderFailedAtom,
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
      // A question retyped from decimal to integer would otherwise carry a
      // fraction the backend rejects at submit.
      if (
        value === undefined ||
        (question.type === "integer" && !Number.isInteger(value))
      ) {
        return undefined;
      }
      return { type: "number", value };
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

/** Every question id at any depth, groups included. */
function allQuestionIds(questions: Question[], ids = new Set<string>()) {
  for (const question of questions) {
    ids.add(question.id);
    allQuestionIds(question.questions ?? [], ids);
  }
  return ids;
}

/** Whether Copy Last may write this question. Structured answers are
 *  separate records a stored response never carries, and the clinician
 *  cannot change a read-only answer once it is written. Groups — plugin
 *  groups included — hold plain child answers. */
function isCopyable(question: Question): boolean {
  if (question.read_only || question.type === "display") return false;
  if (question.type === "group") return true;
  return question.type !== "structured" && !question.structured_type;
}

/** Revives stored results onto the current questions. `skipped` counts
 *  answered stored items that produced no response, at any depth. */
function reviveResults(
  questions: Question[],
  stored: unknown[],
  tally: { skipped: number },
): Record<string, QuestionnaireResponse> {
  const byId = indexQuestions(questions);
  const responses: Record<string, QuestionnaireResponse> = {};

  for (const item of stored) {
    if (!isRecord(item) || typeof item.question_id !== "string") continue;
    const question = byId.get(item.question_id);
    // A duplicate entry for one question: the first one wins.
    if (question && responses[question.id]) continue;
    const answered = hasStoredContent(item);
    if (!question || !isCopyable(question)) {
      if (answered) tally.skipped++;
      continue;
    }
    const note =
      typeof item.note === "string" && item.note ? item.note : undefined;

    if (question.type === "group") {
      if (!Array.isArray(item.sub_results)) {
        if (answered) tally.skipped++;
        continue;
      }
      // Answers inside the rows are counted where they are dropped.
      const rows = item.sub_results
        .filter(Array.isArray)
        .map((row) =>
          Object.values(reviveResults(question.questions ?? [], row, tally)),
        )
        .filter((row) => row.length > 0);
      if (!rows.length && !note) continue;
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

    const values = (Array.isArray(item.values) ? item.values : [])
      .filter(isRecord)
      .map((entry) => reviveValue(question, entry))
      .filter((entry): entry is ResponseValue => entry !== undefined);
    if (!values.length && !note) {
      if (answered) tally.skipped++;
      continue;
    }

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

/** An unanswered response: no values, and none of the authored defaults
 *  `initializeResponses` would seed. */
function emptyResponse(question: Question): QuestionnaireResponse {
  return {
    question_id: question.id,
    link_id: question.link_id,
    structured_type: question.structured_type ?? null,
    values: [],
    ...(question.type === "group" ? { sub_results: [] } : {}),
  };
}

/** In copied rows, a child the last form showed but did not answer is left
 *  empty rather than re-seeded with its authored default. */
function clearUnansweredInRows(
  group: Question,
  merged: QuestionnaireResponse,
  revived: QuestionnaireResponse | undefined,
  shownLastTime: Set<string>,
): QuestionnaireResponse {
  const children = indexQuestions(group.questions ?? []);
  return {
    ...merged,
    sub_results: merged.sub_results?.map((row, index) => {
      const revivedRow = new Map(
        (revived?.sub_results?.[index] ?? []).map((entry) => [
          entry.question_id,
          entry,
        ]),
      );
      return row.map((entry) => {
        const child = children.get(entry.question_id);
        if (!child) return entry;
        const revivedEntry = revivedRow.get(entry.question_id);
        if (!revivedEntry) {
          return shownLastTime.has(child.id) && isCopyable(child)
            ? emptyResponse(child)
            : entry;
        }
        return child.type === "group" && entry.sub_results
          ? clearUnansweredInRows(child, entry, revivedEntry, shownLastTime)
          : entry;
      });
    }),
  };
}

export interface CopiedResponses {
  /** Responses to write over the live ones, keyed by question id: the
   *  copied answers, plus empty responses for questions the last form
   *  showed but left unanswered. */
  responses: Record<string, QuestionnaireResponse>;
  /** Questions that received an answer from the last response. */
  answered: number;
  /** Answers of the last response that could not be copied: their question
   *  was removed, retyped, made read-only, or lost the chosen option. */
  skipped: number;
}

/**
 * Answers of a stored response (`responses` as the API returns it) that
 * still fit the current questionnaire. `previousQuestions` are the questions
 * of the questionnaire version that response was submitted against. A
 * question in it the response left unanswered is cleared, so the copy
 * matches the last form; a question added since keeps what it has.
 */
export function copyableResponses(
  questions: Question[],
  stored: unknown,
  previousQuestions: Question[] | undefined,
): CopiedResponses {
  const tally = { skipped: 0 };
  const storedItems = Array.isArray(stored) ? stored : [];
  const revived = reviveResults(questions, storedItems, tally);
  const { responses: merged, dropped } = mergeDraftResponses(
    questions,
    revived,
  );

  const responses: Record<string, QuestionnaireResponse> = {};
  for (const id of Object.keys(revived)) {
    const response = merged[id];
    const answered =
      !!response?.note ||
      !!response?.sub_results?.length ||
      !!response?.values.some(entryIsAnswered);
    if (answered) responses[id] = response;
  }
  const answered = Object.keys(responses).length;

  if (previousQuestions) {
    const shownLastTime = allQuestionIds(previousQuestions);
    // An answer that could not be copied leaves the live one alone; only a
    // question the last form left blank is cleared.
    const answeredLastTime = new Set(
      storedItems
        .filter((item) => isRecord(item) && hasStoredContent(item))
        .map((item) => (item as Record<string, unknown>).question_id),
    );
    for (const question of indexQuestions(questions).values()) {
      const copied = responses[question.id];
      if (copied && question.type === "group") {
        responses[question.id] = clearUnansweredInRows(
          question,
          copied,
          revived[question.id],
          shownLastTime,
        );
      } else if (
        !copied &&
        !answeredLastTime.has(question.id) &&
        shownLastTime.has(question.id) &&
        isCopyable(question)
      ) {
        responses[question.id] = emptyResponse(question);
      }
    }
  }

  return { responses, answered, skipped: tally.skipped + dropped.length };
}

/** A structured answer, or a row holding one, the clinician entered. */
function hasStructuredAnswer(response: QuestionnaireResponse): boolean {
  if (response.sub_results?.some((row) => row.some(hasStructuredAnswer))) {
    return true;
  }
  return (
    !!response.structured_type &&
    (response.values.some(entryIsAnswered) || !!response.note)
  );
}

/**
 * Copied rows never carry structured answers, so keep the live ones in
 * place: row i keeps the live structured answers of row i, and a live row
 * past the copied ones survives (with every row before it) when it holds
 * structured answers. Rows keep their positions, which the row-scoped
 * render-failed marks and React row keys depend on.
 */
function keepLiveStructuredRows(
  live: QuestionnaireResponse[][],
  copied: QuestionnaireResponse[][],
): QuestionnaireResponse[][] {
  let length = copied.length;
  live.forEach((row, index) => {
    if (row.some(hasStructuredAnswer)) length = Math.max(length, index + 1);
  });
  return Array.from({ length }, (_, index) => {
    const copiedRow = copied[index];
    const liveRow = live[index];
    if (!copiedRow) return liveRow;
    if (!liveRow) return copiedRow;
    const liveById = new Map(
      liveRow.map((entry) => [entry.question_id, entry]),
    );
    return copiedRow.map((entry) => {
      const liveEntry = liveById.get(entry.question_id);
      if (!liveEntry) return entry;
      if (entry.structured_type) {
        return liveEntry.structured_type === entry.structured_type
          ? liveEntry
          : entry;
      }
      if (entry.sub_results && liveEntry.sub_results) {
        return {
          ...entry,
          sub_results: keepLiveStructuredRows(
            liveEntry.sub_results,
            entry.sub_results,
          ),
        };
      }
      return entry;
    });
  });
}

/** The row index a render-failed key records under top-level group
 *  `groupId` (see `renderFailedKey`), if any. */
function renderFailedRow(key: string, groupId: string): number | undefined {
  const marker = `@${groupId}:`;
  const at = key.indexOf(marker);
  if (at === -1) return undefined;
  return parseInt(key.slice(at + marker.length), 10);
}

/**
 * Write copied responses over the live ones. Structured questions keep what
 * they have, including inside repeating-group rows. Validation errors on
 * the overwritten questions (and their rows) are cleared, as an edit clears
 * them, and so are render-failed marks of rows that no longer exist.
 */
export function applyCopiedResponses(
  store: FormStore,
  copied: Record<string, QuestionnaireResponse>,
) {
  const live = store.get(responsesAtom);
  const next = { ...live };
  const rowCounts = new Map<string, number>();
  for (const [id, response] of Object.entries(copied)) {
    const liveRows = live[id]?.sub_results;
    if (response.sub_results && liveRows) {
      const rows = keepLiveStructuredRows(liveRows, response.sub_results);
      next[id] = { ...response, sub_results: rows };
      rowCounts.set(id, rows.length);
    } else {
      next[id] = response;
    }
  }
  store.set(responsesAtom, next);

  const ids = new Set(Object.keys(copied));
  store.set(errorsAtom, (errors) =>
    errors.filter(
      (error) =>
        !ids.has(error.question_id) &&
        !ids.has(error.response_path?.[0]?.questionId ?? ""),
    ),
  );
  store.set(structuredRenderFailedAtom, (failed) => {
    const kept = new Set(
      [...failed].filter((key) =>
        [...rowCounts].every(([groupId, count]) => {
          const row = renderFailedRow(key, groupId);
          return row === undefined || row < count;
        }),
      ),
    );
    return kept.size === failed.size ? failed : kept;
  });
}
