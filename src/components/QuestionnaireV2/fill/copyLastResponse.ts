import { entryIsAnswered } from "@/components/QuestionnaireV2/form/engine/inputs/answeredEntry";
import {
  errorsAtom,
  initializeResponses,
  responsesAtom,
} from "@/components/QuestionnaireV2/form/engine/store";
import {
  findFirstQuestion,
  flattenQuestions,
} from "@/components/QuestionnaireV2/shared/questionTree";

import type { Code } from "@/types/base/code/code";
import type {
  QuestionnaireResponse,
  ResponseValue,
} from "@/types/questionnaire/form";
import type { Question } from "@/types/questionnaire/question";
import type {
  ResourceQuestionnaireAnswer,
  ResourceQuestionnaireAnswerValue,
} from "@/types/questionnaire/resourceQuestionnaireResponseApi";

import type { FormStore } from "./StoreRegistrar";
import { mergeDraftResponses } from "./draft/draftMerge";

/**
 * "Copy Last": turn the answers of the last submitted response of a
 * questionnaire into live fill responses.
 *
 * The server stores what the submit serializer sent
 * (`submit/serializeValues.ts`): `{ value, unit, coding }` entries with every
 * value stringified, non-repeating groups flattened, and no structured
 * answers (those are separate resources, never part of the response). The
 * current question decides how each entry revives, and the result goes
 * through the same compatibility merge as a draft, so options or units
 * removed since that submission are not carried over.
 */

/** One stored answer. The patient response API types `responses` as live
 *  form responses, which they are not, so the input is checked at runtime. */
interface StoredAnswer extends ResourceQuestionnaireAnswer {
  body_site?: unknown;
  method?: unknown;
  sub_results?: StoredAnswer[][];
}

// Mirrors the backend's BOOLEAN_TRUE_STRINGS / BOOLEAN_FALSE_STRINGS.
const TRUE_STRINGS = new Set(["true", "on", "ok", "y", "yes", "1"]);
const FALSE_STRINGS = new Set(["false", "off", "no", "n", "0"]);
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStoredAnswer(item: unknown): item is StoredAnswer {
  return isRecord(item) && typeof item.question_id === "string";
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
  stored: ResourceQuestionnaireAnswerValue,
): ResponseValue | undefined {
  const raw = stored.value == null ? undefined : String(stored.value);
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

    case "date":
    case "dateTime": {
      const value = parseDate(raw);
      return value ? { type: question.type, value } : undefined;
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

function storedNote(item: StoredAnswer): string | undefined {
  return typeof item.note === "string" && item.note.trim()
    ? item.note
    : undefined;
}

function hasStoredContent(item: StoredAnswer): boolean {
  if (storedNote(item)) return true;
  if (Array.isArray(item.sub_results) && item.sub_results.length) return true;
  return (
    Array.isArray(item.values) &&
    item.values.some(
      (entry) =>
        isRecord(entry) &&
        ((entry.value != null && entry.value !== "") || !!asCode(entry.coding)),
    )
  );
}

function isStructured(question: Question): boolean {
  return (
    question.type === "structured" ||
    (question.type !== "group" && !!question.structured_type)
  );
}

/**
 * Whether Copy Last may write this question. Structured answers are
 * separate records a stored response never carries, and the clinician
 * cannot change a read-only answer once it is written. A repeating group
 * is copied whole, so one holding structured questions is skipped: its
 * copied rows would drop the structured answers in the live rows.
 */
function isCopyable(question: Question): boolean {
  if (question.read_only || question.type === "display") return false;
  if (question.type === "group") {
    return !findFirstQuestion(question.questions ?? [], isStructured);
  }
  return !isStructured(question);
}

/** Answerable questions by id: plain questions and repeating groups, with
 *  non-repeating groups flattened, as the stored results are. */
function indexQuestions(questions: Question[]): Map<string, Question> {
  const byId = new Map<string, Question>();
  const walk = (list: Question[]) => {
    for (const question of list) {
      if (question.type === "group" && !question.repeats) {
        walk(question.questions ?? []);
      } else {
        byId.set(question.id, question);
      }
    }
  };
  walk(questions);
  return byId;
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

function hasContent(response: QuestionnaireResponse): boolean {
  return (
    !!response.note ||
    !!response.sub_results?.length ||
    response.values.some(entryIsAnswered)
  );
}

interface ReviveContext {
  /** Answered stored items that produced no response, at any depth. */
  skipped: number;
  /** Every question id of the version the last response was submitted
   *  against, when known. */
  shownLastTime?: Set<string>;
}

/**
 * Revives stored results onto the current questions. A question the last
 * form showed but left blank gets an empty response, at every level and in
 * every row, so the merge leaves it empty instead of seeding its authored
 * default; a question added since is left out and keeps what it has.
 */
function reviveResults(
  questions: Question[],
  stored: unknown[],
  context: ReviveContext,
): Record<string, QuestionnaireResponse> {
  const byId = indexQuestions(questions);
  const responses: Record<string, QuestionnaireResponse> = {};
  const answeredHere = new Set<string>();

  for (const item of stored) {
    if (!isStoredAnswer(item)) continue;
    const question = byId.get(item.question_id);
    // A duplicate entry for one question: the first one wins.
    if (question && responses[question.id]) continue;
    const answered = hasStoredContent(item);
    if (answered) answeredHere.add(item.question_id);
    const skip = () => {
      if (answered) context.skipped++;
    };
    if (!question || !isCopyable(question)) {
      // A repeating group holding structured questions is never copied, by
      // design rather than because the questionnaire changed.
      if (question?.type !== "group" || question.read_only) skip();
      continue;
    }
    const note = storedNote(item);

    if (question.type === "group") {
      if (!Array.isArray(item.sub_results)) {
        skip();
        continue;
      }
      // Answers inside the rows are counted where they are dropped.
      const rows = item.sub_results
        .filter(Array.isArray)
        .map((row) =>
          Object.values(reviveResults(question.questions ?? [], row, context)),
        )
        .filter((row) => row.some(hasContent));
      if (!rows.length && !note) continue;
      responses[question.id] = {
        ...emptyResponse(question),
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
      skip();
      continue;
    }

    const bodySite = asCode(item.body_site);
    const method = asCode(item.method);
    responses[question.id] = {
      ...emptyResponse(question),
      values: question.repeats ? values : values.slice(0, 1),
      ...(note && { note }),
      ...(bodySite && { body_site: bodySite }),
      ...(method && { method }),
    };
  }

  // An answer that could not be copied leaves the live one alone; only a
  // question the last form left blank is cleared.
  for (const question of byId.values()) {
    if (
      !responses[question.id] &&
      !answeredHere.has(question.id) &&
      context.shownLastTime?.has(question.id) &&
      isCopyable(question)
    ) {
      responses[question.id] = emptyResponse(question);
    }
  }

  return responses;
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
 * of the questionnaire version that response was submitted against: a
 * question in it the response left unanswered is cleared, so the copy
 * matches the last form, while a question added since keeps what it has.
 */
export function copyableResponses(
  questions: Question[],
  stored: unknown,
  previousQuestions: Question[] | undefined,
): CopiedResponses {
  const context: ReviveContext = {
    skipped: 0,
    shownLastTime:
      previousQuestions &&
      new Set(
        flattenQuestions(previousQuestions).map(({ question }) => question.id),
      ),
  };
  const revived = reviveResults(
    questions,
    Array.isArray(stored) ? stored : [],
    context,
  );
  const { responses: merged, dropped } = mergeDraftResponses(
    questions,
    revived,
  );

  const responses: Record<string, QuestionnaireResponse> = {};
  let answered = 0;
  for (const [id, entry] of Object.entries(revived)) {
    const response = merged[id];
    if (!hasContent(entry)) {
      // Left blank last time: clear it.
      responses[id] = response;
      continue;
    }
    // Every value was dropped (its option was removed since): like any
    // answer that cannot be copied, the live one stays, note included.
    const valuesLost =
      entry.values.length > 0 && !response.values.some(entryIsAnswered);
    if (!valuesLost && hasContent(response)) {
      responses[id] = response;
      answered++;
    }
  }
  return { responses, answered, skipped: context.skipped + dropped.length };
}

/** Whether Copy Last can ever fill anything in this questionnaire: a
 *  structured-only one never can, since stored responses hold no
 *  structured answers. */
export function hasCopyableQuestions(questions: Question[]): boolean {
  return [...indexQuestions(questions).values()].some(isCopyable);
}

/**
 * Whether a form holds answers Copy Last would replace — typed, or from a
 * resumed draft: a note, a repeat row, or plain values other than the
 * authored defaults it was seeded with. Structured answers are never
 * replaced, so they do not count.
 */
export function formHasEnteredAnswers(
  store: FormStore,
  questions: Question[],
): boolean {
  const live = store.get(responsesAtom);
  const seed = initializeResponses(questions);
  const answeredValues = (response: QuestionnaireResponse | undefined) =>
    JSON.stringify(response?.values.filter(entryIsAnswered) ?? []);
  return [...indexQuestions(questions).values()].some((question) => {
    const response = live[question.id];
    if (!response || !isCopyable(question)) return false;
    return (
      !!response.note ||
      !!response.sub_results?.length ||
      answeredValues(response) !== answeredValues(seed[question.id])
    );
  });
}

/**
 * Write copied responses over the live ones. Structured questions, and
 * repeating groups holding them, are never among them. As an edit does,
 * this clears the validation errors of the overwritten questions and of
 * their repeat rows.
 */
export function applyCopiedResponses(
  store: FormStore,
  copied: Record<string, QuestionnaireResponse>,
) {
  store.set(responsesAtom, { ...store.get(responsesAtom), ...copied });
  const ids = new Set(Object.keys(copied));
  store.set(errorsAtom, (errors) =>
    errors.filter(
      (error) =>
        !ids.has(error.question_id) &&
        !ids.has(error.response_path?.[0]?.questionId ?? ""),
    ),
  );
}
