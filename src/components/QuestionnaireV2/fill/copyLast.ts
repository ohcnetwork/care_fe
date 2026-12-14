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
import {
  restoreStoredValue,
  type StoredAnswer,
} from "@/components/QuestionnaireV2/shared/storedAnswers";

import type { Code } from "@/types/base/code/code";
import type {
  QuestionnaireResponse,
  ResponseValue,
} from "@/types/questionnaire/form";
import type { Question } from "@/types/questionnaire/question";

import type { FormStore } from "./StoreRegistrar";
import {
  draftResponseHasContent,
  filterAvailableEntries,
} from "./draft/draftMerge";

/**
 * Copy Last: the answers of a questionnaire's last submitted response, as
 * responses for the live form.
 *
 * Only plain answers are copied. Structured answers are separate records a
 * response does not hold, and a read-only answer is not the clinician's to
 * change. A plugin's registered group holds plain answers, so it is copied
 * like any other group.
 */

function isStructured(question: Question) {
  return (
    question.type === "structured" ||
    (!!question.structured_type && question.type !== "group")
  );
}

/** A repeating group is copied whole, so one holding a question Copy Last
 *  never writes is left out: its copied rows would replace that question's
 *  answers in the live rows. */
function isProtected(question: Question) {
  return isStructured(question) || !!question.read_only;
}

/** The questions Copy Last writes, keyed by id the way stored answers are:
 *  non-repeating groups flattened, repeating groups whole. */
function copyableQuestions(questions: Question[]): Map<string, Question> {
  const byId = new Map<string, Question>();
  const walk = (list: Question[]) => {
    for (const question of list) {
      if (
        question.read_only ||
        question.type === "display" ||
        isStructured(question)
      ) {
        continue;
      }
      if (question.type === "group" && !question.repeats) {
        walk(question.questions ?? []);
      } else if (
        question.type !== "group" ||
        !findFirstQuestion(question.questions ?? [], isProtected)
      ) {
        byId.set(question.id, question);
      }
    }
  };
  walk(questions);
  return byId;
}

export function canCopyLast(questions: Question[]): boolean {
  return copyableQuestions(questions).size > 0;
}

function storedHasContent(answer: StoredAnswer): boolean {
  return (
    !!answer.note?.trim() ||
    !!answer.sub_results?.length ||
    (answer.values ?? []).some(
      (entry) => (entry.value != null && entry.value !== "") || !!entry.coding,
    )
  );
}

function isCode(value: unknown): value is Code {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as Code).system === "string" &&
    typeof (value as Code).code === "string"
  );
}

/** Whether a restored choice entry is a current option, code included: a
 *  coded option removed since can keep the display text of another. */
function isOfferedOption(question: Question, entry: ResponseValue): boolean {
  const options = question.answer_option;
  if (question.type !== "choice" || !options?.length) return true;
  return options.some(
    (option) =>
      option.value === entry.value &&
      option.code?.code === entry.coding?.code &&
      option.code?.system === entry.coding?.system,
  );
}

/** Shaped as `initializeResponses` seeds it: a form drops a seed whose
 *  `structured_type` differs, as a plugin group's does from null. */
function emptyResponse(question: Question): QuestionnaireResponse {
  return {
    question_id: question.id,
    link_id: question.link_id,
    structured_type: question.structured_type ?? null,
    values: [],
    ...(question.type === "group" ? { sub_results: [] } : {}),
  };
}

export interface CopiedResponses {
  /** Responses to write over the live ones: the copied answers, and empty
   *  responses for questions the last form showed but left blank. */
  responses: Record<string, QuestionnaireResponse>;
  /** Questions given an answer. */
  copied: number;
  /** Answered questions of the last form that were not copied, in full or
   *  in part: removed or changed since, or read-only or structured now. */
  skipped: number;
}

/**
 * The last response's answers that fit the current questions.
 * `previousQuestions` are the questions of the version it was submitted
 * against: one it showed but left blank is cleared, so the copy matches the
 * last form, while one added since keeps what it has. An answer that cannot
 * be copied leaves the live answer alone.
 *
 * `keepTakenAt` keeps when each answer was taken. An edit corrects the same
 * answers, while Copy Last records new ones, taken now.
 */
export function copyLastResponses(
  questions: Question[],
  stored: readonly StoredAnswer[],
  previousQuestions: Question[] = [],
  { keepTakenAt = false }: { keepTakenAt?: boolean } = {},
): CopiedResponses {
  const previousTypes = new Map(
    flattenQuestions(previousQuestions).map(({ question }) => [
      question.id,
      question.type,
    ]),
  );
  let skipped = 0;

  const toResponse = (
    question: Question,
    answer: StoredAnswer,
  ): QuestionnaireResponse | undefined => {
    // A question keeps its id when its type is edited, and a stored value
    // read as another type can turn into a different answer ("6" as a date).
    const previousType = previousTypes.get(question.id);
    if (previousType && previousType !== question.type) {
      skipped++;
      return undefined;
    }
    const note = answer.note?.trim() ? answer.note : undefined;
    if (question.type === "group") {
      const children = question.questions ?? [];
      const rows = (answer.sub_results ?? []).map((row) =>
        Object.values({
          ...initializeResponses(children),
          ...revive(children, row),
        }),
      );
      return { ...emptyResponse(question), sub_results: rows, note };
    }

    const values = (answer.values ?? [])
      .map((entry) => restoreStoredValue(question, entry))
      .filter(entryIsAnswered);
    const kept = filterAvailableEntries(question, values).kept.filter((entry) =>
      isOfferedOption(question, entry),
    );
    const storedCount = (answer.values ?? []).filter(
      (entry) => (entry.value != null && entry.value !== "") || entry.coding,
    ).length;
    // A question that stopped repeating keeps one answer of several.
    if (kept.length < storedCount || (!question.repeats && kept.length > 1)) {
      skipped++;
    }
    if (storedCount > 0 && kept.length === 0) return undefined;
    return {
      ...emptyResponse(question),
      values: question.repeats ? kept : kept.slice(0, 1),
      note,
      ...(isCode(answer.body_site) && { body_site: answer.body_site }),
      ...(isCode(answer.method) && { method: answer.method }),
      ...(keepTakenAt && answer.taken_at && { taken_at: answer.taken_at }),
    };
  };

  const revive = (
    list: Question[],
    answers: readonly StoredAnswer[],
  ): Record<string, QuestionnaireResponse> => {
    const byId = copyableQuestions(list);
    const responses: Record<string, QuestionnaireResponse> = {};
    const answered = new Set<string>();
    for (const answer of answers) {
      if (!storedHasContent(answer) || answered.has(answer.question_id)) {
        continue;
      }
      answered.add(answer.question_id);
      const question = byId.get(answer.question_id);
      const response = question && toResponse(question, answer);
      if (response) responses[answer.question_id] = response;
      else if (!question) skipped++;
    }
    for (const question of byId.values()) {
      if (!answered.has(question.id) && previousTypes.has(question.id)) {
        responses[question.id] = emptyResponse(question);
      }
    }
    return responses;
  };

  const responses = revive(questions, stored);
  const copied = Object.values(responses).filter(
    draftResponseHasContent,
  ).length;
  return { responses, copied, skipped };
}

/**
 * Writes copied responses over the live ones and, as an edit does, clears
 * their validation errors. Returns an undo that puts back what they
 * replaced.
 */
export function applyCopiedResponses(
  store: FormStore,
  copied: Record<string, QuestionnaireResponse>,
): () => void {
  const live = store.get(responsesAtom);
  const replaced = Object.fromEntries(
    Object.keys(copied)
      .filter((id) => live[id])
      .map((id) => [id, live[id]]),
  );
  const ids = new Set(Object.keys(copied));
  store.set(responsesAtom, { ...live, ...copied });
  store.set(errorsAtom, (errors) =>
    errors.filter(
      (error) =>
        !ids.has(error.question_id) &&
        !ids.has(error.response_path?.[0]?.questionId ?? ""),
    ),
  );
  return () =>
    store.set(responsesAtom, (current) => ({ ...current, ...replaced }));
}
