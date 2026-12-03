/**
 * The questionnaire actions a fill session offers a federated agent.
 *
 * These strings are agent-facing, not user-facing: descriptions are what an
 * LLM plans against and error strings are what it reads to correct itself,
 * so they stay in English and out of i18next (a locale-dependent contract
 * would make the agent's behaviour depend on the clinician's UI language).
 *
 * Nothing here writes state directly — `invokeAction` validates the input
 * against the schema and re-checks the scope before any `run` below is
 * reached.
 */
import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from "react";
import { z } from "zod";

import type {
  ActionDefinition,
  ActionDescriptor,
  ActionRunResult,
  ActionScope,
} from "@/lib/actions";
import {
  getActionsVersion,
  invokeAction,
  listActions,
  subscribeToActions,
  useRegisterAction,
} from "@/lib/actions";

import { entryIsAnswered } from "@/components/QuestionnaireV2/form/engine/inputs/answeredEntry";
import {
  getResponsesAtPath,
  getScopedResponses,
  responseMap,
  updateResponsesAtPath,
} from "@/components/QuestionnaireV2/form/engine/responseScope";
import {
  buildLinkIndex,
  clearQuestionErrorsInState,
  initializeResponses,
  isQuestionEnabledInState,
  responsesAtom,
  structuredRenderFailedAtom,
} from "@/components/QuestionnaireV2/form/engine/store";

import type { StructuredSlotState } from "@/components/QuestionnaireV2/structured/registry";
import type { Code } from "@/types/base/code/code";
import type {
  QuestionnaireResponse,
  ResponsePath,
  ResponsePathEntry,
  ResponseValue,
} from "@/types/questionnaire/form";
import type {
  AnswerOption,
  EnableWhen,
  Question,
} from "@/types/questionnaire/question";
import type { ValueSetConfig } from "@/types/valueSet/valueSet";

import type { FormStore } from "./StoreRegistrar";
import type { FillFormEntry } from "./formSession";
import { coerceStructuredFillValue } from "./structuredFillValue";
import type { FillSubject } from "./subject";
import { isPatientBound } from "./subject";

type GetStore = (key: string) => FormStore | undefined;

/** Bound writes so repeated answers and structured rows fit in drafts. */
const MAX_RESPONSE_ENTRIES = 100;
const MAX_RESPONSE_TEXT_LENGTH = 10_000;
const MAX_LINK_ID_LENGTH = 256;
const MAX_NOTE_LENGTH = 10_000;

/** Structured-row keys the host fills in from its own data (e.g. every
 *  location a service_request's activity definition is enabled at) rather
 *  than from model output. The size guard below exists to catch runaway
 *  LLM text, so these are excluded from it — a legitimately long host list
 *  should not be able to trip a check meant for hallucinated content. */
const HOST_POPULATED_KEYS = new Set(["locations"]);

function structuredEntrySize(value: unknown): number {
  return JSON.stringify(value, (key, val) =>
    HOST_POPULATED_KEYS.has(key) ? undefined : val,
  ).length;
}

const setResponseSchema = z.object({
  questionnaire_id: z.string().max(MAX_LINK_ID_LENGTH).optional(),
  link_id: z.string().max(MAX_LINK_ID_LENGTH),
  row_path: z.array(z.number().int().min(0)).optional(),
  values: z
    .array(
      z.union([
        z.string().max(MAX_RESPONSE_TEXT_LENGTH),
        z.number(),
        z.boolean(),
        z
          .record(z.string(), z.json())
          .refine(
            (value) => structuredEntrySize(value) <= MAX_RESPONSE_TEXT_LENGTH,
            "Structured entries must be at most 10000 characters",
          ),
      ]),
    )
    .max(MAX_RESPONSE_ENTRIES),
  note: z.string().max(MAX_NOTE_LENGTH).optional(),
});

type SetResponseInput = z.infer<typeof setResponseSchema>;

// `.default({})` so an agent that calls a no-argument action with no
// argument at all still parses — the alternative is a confusing
// "Invalid input" for the one action that takes nothing.
const listFormsSchema = z.object({}).default({});

type ListFormsInput = z.infer<typeof listFormsSchema>;

type CoercionResult =
  { ok: true; value: ResponseValue } | { ok: false; error: string };

type RawValue = SetResponseInput["values"][number];

/** A terminology code as `ValueSetSelect` hands it over: every part set. */
const codeSchema = z.object({
  code: z.string().trim().min(1),
  system: z.string().trim().min(1),
  display: z.string().trim().min(1),
});

const quantitySchema = z.object({
  value: z.number(),
  unit: codeSchema.optional(),
  coding: codeSchema.optional(),
});

/** A value-set choice stores exactly what `ValueSetChoiceInput` writes on a
 *  pick: the display as the value and the full code as `coding`, which is
 *  what the field renders and what submit sends. */
function coerceCodedChoice(question: Question, raw: RawValue): CoercionResult {
  const parsed =
    typeof raw === "object" ? codeSchema.safeParse(raw) : undefined;
  if (!parsed?.success) {
    return {
      ok: false,
      error: `Question "${question.link_id}" expects coded values as { code, system, display } objects, each a non-empty string`,
    };
  }
  const coding = parsed.data;
  return { ok: true, value: { type: "string", value: coding.display, coding } };
}

/** A quantity stores what `QuantityInput` writes: the unit (the question's
 *  default when none is given) and a `coding` mirroring it unless one is
 *  sent, since the backend checks `coding` against the unit value set. */
function coerceQuantity(question: Question, raw: RawValue): CoercionResult {
  const parsed =
    typeof raw === "object" ? quantitySchema.safeParse(raw) : undefined;
  if (!parsed?.success) {
    return {
      ok: false,
      error: `Question "${question.link_id}" expects quantity objects { value: number, unit?: { code, system, display }, coding?: { code, system, display } }; value must be a finite number and each code part a non-empty string`,
    };
  }
  const { value, coding } = parsed.data;
  const unit = parsed.data.unit ?? question.unit;
  return {
    ok: true,
    value: { type: "quantity", value, unit, coding: coding ?? unit },
  };
}

/** 24-hour "HH:mm", optionally with seconds — what `<input type="time">`
 *  (and therefore `TimeInput`) round-trips. */
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

/** Convert scalar answers to the same values their inputs store. */
function coerceResponseValue(
  question: Question,
  raw: string | number | boolean,
): CoercionResult {
  switch (question.type) {
    case "string":
    case "text":
    case "url":
      return { ok: true, value: { type: "string", value: String(raw) } };

    case "choice":
      return coerceChoice(question, raw);

    case "integer":
    case "decimal": {
      const value = coerceNumber(raw);
      if (value === undefined) {
        return {
          ok: false,
          error: `"${String(raw)}" is not a number (question "${question.link_id}" is ${question.type})`,
        };
      }
      if (question.type === "integer" && !Number.isInteger(value)) {
        return {
          ok: false,
          error: `"${String(raw)}" is not a whole number (question "${question.link_id}" is integer)`,
        };
      }
      return { ok: true, value: { type: "number", value } };
    }

    case "boolean": {
      const value = coerceBoolean(raw);
      if (value === undefined) {
        return {
          ok: false,
          error: `"${String(raw)}" is not a yes/no answer for question "${question.link_id}"`,
        };
      }
      return { ok: true, value: { type: "boolean", value } };
    }

    case "date": {
      if (typeof raw !== "string" || !z.iso.date().safeParse(raw).success) {
        return {
          ok: false,
          error: `Question "${question.link_id}" expects a date in YYYY-MM-DD format`,
        };
      }
      // Date-only ISO strings otherwise parse as UTC and can display the
      // previous calendar day. The date picker stores local midnight.
      return {
        ok: true,
        value: { type: "date", value: new Date(`${raw}T00:00:00`) },
      };
    }

    case "dateTime": {
      if (
        typeof raw !== "string" ||
        !z.iso.datetime({ local: true, offset: true }).safeParse(raw).success
      ) {
        return {
          ok: false,
          error: `Question "${question.link_id}" expects an ISO datetime (YYYY-MM-DDTHH:mm, optionally with seconds and a timezone)`,
        };
      }
      return { ok: true, value: { type: "dateTime", value: new Date(raw) } };
    }

    case "time": {
      // `TimeInput` writes exactly what `<input type="time">` produces, so
      // the stored shape is the raw "HH:mm" (optionally with seconds)
      // string — anything else renders empty in the field.
      const value = String(raw).trim();
      if (!TIME_PATTERN.test(value)) {
        return {
          ok: false,
          error: `"${value}" is not a time for question "${question.link_id}" (expected 24-hour HH:mm)`,
        };
      }
      return { ok: true, value: { type: "time", value } };
    }

    default:
      return {
        ok: false,
        error: `Question "${question.link_id}" is of type ${question.type}, which this action cannot set`,
      };
  }
}

/** Only a finite number, or a non-blank string that parses to one:
 *  `Number("")` is 0 and `Number(true)` is 1, neither a clinical answer. */
function coerceNumber(raw: string | number | boolean): number | undefined {
  if (typeof raw === "boolean") return undefined;
  if (typeof raw === "string" && raw.trim() === "") return undefined;
  const value = Number(raw);
  return Number.isFinite(value) ? value : undefined;
}

/** `Boolean("false")` is `true` — a silent wrong answer on a clinical form
 *  is exactly what this choke point exists to prevent, so strings are
 *  matched against the words a model actually emits and anything else is
 *  an error. */
function coerceBoolean(raw: string | number | boolean): boolean | undefined {
  if (typeof raw === "boolean") return raw;
  if (typeof raw === "number")
    return raw === 1 || (raw === 0 ? false : undefined);
  const normalized = raw.trim().toLowerCase();
  if (["true", "yes", "y", "1"].includes(normalized)) return true;
  if (["false", "no", "n", "0"].includes(normalized)) return false;
  return undefined;
}

/** A choice question with a fixed option list may only receive one of its
 *  options — and it carries that option's `coding` through, the same way
 *  `initializeResponses` seeds pre-selected options. */
function coerceChoice(
  question: Question,
  raw: string | number | boolean,
): CoercionResult {
  const text = String(raw);
  const options = question.answer_option;
  if (!options?.length) {
    // A value-set-backed choice renders through `ValueSetSelect`, which
    // reads `values[0].coding` — an uncoded string would show the
    // clinician an EMPTY field while `forms.list` called it answered and
    // submit carried no code. Only a coded answer is a real answer here,
    // and this action has no parameter for one.
    if (question.answer_value_set) {
      return {
        ok: false,
        error: `Question "${question.link_id}" requires a coded value from a value set; free text is not accepted`,
      };
    }
    return { ok: true, value: { type: "string", value: text } };
  }
  const option =
    options.find((candidate) => candidate.value === text) ??
    options.find(
      (candidate) =>
        candidate.value.toLowerCase() === text.toLowerCase() ||
        candidate.display?.toLowerCase() === text.toLowerCase(),
    );
  if (!option) {
    return {
      ok: false,
      error: `"${text}" is not an option for question "${question.link_id}" (expected one of: ${options
        .map((candidate) => candidate.value)
        .join(", ")})`,
    };
  }
  return {
    ok: true,
    value: {
      type: "string",
      value: option.value,
      coding: option.code ?? undefined,
    },
  };
}

/** The question and every ancestor above it. The ancestors matter because
 *  `composeBatch` skips a disabled group WITHOUT descending into it — a
 *  child of a hidden group never reaches the server either, however
 *  enabled the child's own conditions are. */
function findQuestionPath(
  questions: Question[],
  linkId: string,
): Question[] | undefined {
  for (const question of questions) {
    if (question.link_id === linkId) return [question];
    const nested = findQuestionPath(question.questions ?? [], linkId);
    if (nested) return [question, ...nested];
  }
  return undefined;
}

/** Whether this question would take part in a submission right now — the
 *  same predicate `composeBatch` and `form/validation` apply. */
function isPathEnabled(
  path: Question[],
  responses: Record<string, QuestionnaireResponse>,
  linkIndex: Record<string, string>,
): boolean {
  return path.every((question) =>
    isQuestionEnabledInState(question, responses, linkIndex),
  );
}

type RowsResult =
  | {
      ok: true;
      responses: Record<string, QuestionnaireResponse>;
      scope: ResponsePath;
    }
  | { ok: false; error: string };

function isRepeatingGroup(question: Question): boolean {
  return question.type === "group" && !!question.repeats;
}

/** Resolve one row per repeating group on the path (`rowPath` lists them
 *  outermost first, missing entries mean row 0), creating a row when its
 *  index is the one right after the group's last row. */
function resolveRows(
  responses: Record<string, QuestionnaireResponse>,
  ancestors: Question[],
  rowPath: number[],
): RowsResult {
  const groups = ancestors.filter(isRepeatingGroup);
  if (rowPath.length > groups.length) {
    return {
      ok: false,
      error: `row_path has ${rowPath.length} entries but the question sits inside ${groups.length} repeating group(s)`,
    };
  }
  const scope: ResponsePathEntry[] = [];
  for (const [depth, group] of groups.entries()) {
    const rowIndex = rowPath[depth] ?? 0;
    const rows =
      getResponsesAtPath(responses, scope)[group.id]?.sub_results ?? [];
    if (rowIndex > rows.length) {
      return {
        ok: false,
        error: `Row ${rowIndex} of repeating group "${group.link_id}" does not exist; it has ${rows.length} rows and index ${rows.length} starts a new one`,
      };
    }
    if (rowIndex === rows.length) {
      // Plain and plugin-registered groups both seed a new row this way
      // (`RepeatingGroup`, `updateGroupRows`).
      const row = Object.values(initializeResponses(group.questions ?? []));
      responses = updateResponsesAtPath(responses, scope, {
        [group.id]: { sub_results: [...rows, row] },
      });
    }
    scope.push({ questionId: group.id, rowIndex });
  }
  return { ok: true, responses, scope };
}

/**
 * Apply one `questionnaire.response.set` call. The action registry has already
 * validated the input's shape; these checks validate its meaning against the
 * live session.
 */
export async function applySetResponse(
  input: SetResponseInput,
  forms: FillFormEntry[],
  getStore: GetStore,
  { subject, isFrozen }: { subject: FillSubject; isFrozen: () => boolean },
): Promise<ActionRunResult> {
  const form = input.questionnaire_id
    ? forms.find((entry) => entry.key === input.questionnaire_id)
    : (forms.find((entry) => entry.isPrimary) ?? forms[0]);
  if (!form) {
    return {
      ok: false,
      error: input.questionnaire_id
        ? `No open form with questionnaire id ${input.questionnaire_id}`
        : "No form is open in this session",
    };
  }

  const path = findQuestionPath(form.questionnaire.questions, input.link_id);
  if (!path) {
    return {
      ok: false,
      error: `No question with link id "${input.link_id}" in "${form.questionnaire.title}"`,
    };
  }
  const question = path[path.length - 1];
  if (question.type === "group" || question.type === "display") {
    return {
      ok: false,
      error: `Question "${input.link_id}" is a ${question.type} question and cannot be answered with plain values`,
    };
  }
  if (question.read_only) {
    return { ok: false, error: `Question "${input.link_id}" is read-only` };
  }
  if (
    question.type !== "structured" &&
    input.values.length > 1 &&
    !question.repeats
  ) {
    return {
      ok: false,
      error: `Question "${input.link_id}" takes a single value`,
    };
  }

  let structuredSlot: StructuredSlotState | undefined;
  if (question.type === "structured") {
    if (!question.structured_type || !isPatientBound(subject)) {
      return {
        ok: false,
        error:
          "Structured answers require a supported type and patient context",
      };
    }
    // Load the component registry only for structured writes. Read the live
    // store and save lock after loading so pending writes cannot overwrite
    // an intervening edit or run while the form is being saved.
    const { resolveStructuredSlotState } =
      await import("@/components/QuestionnaireV2/structured/registry");
    structuredSlot = resolveStructuredSlotState(
      question.structured_type,
      form.questionnaire.subject_type,
      subject,
    );
    if (structuredSlot.kind !== "ready") {
      return {
        ok: false,
        error: `Structured question "${input.link_id}" is unavailable (${structuredSlot.kind})`,
      };
    }
  }
  if (isFrozen()) {
    return { ok: false, error: "The questionnaire is currently being saved" };
  }

  const store = getStore(form.key);
  if (!store) {
    return {
      ok: false,
      error: `Form "${form.questionnaire.title}" is not ready yet`,
    };
  }
  if (
    question.type === "structured" &&
    store.get(structuredRenderFailedAtom).has(question.id)
  ) {
    return {
      ok: false,
      error: `Structured question "${input.link_id}" is unavailable`,
    };
  }
  const rows = resolveRows(
    store.get(responsesAtom),
    path.slice(0, -1),
    input.row_path ?? [],
  );
  if (!rows.ok) return rows;
  const { responses, scope } = rows;
  const current = getResponsesAtPath(responses, scope)[question.id];
  if (!current) {
    // Every non-group question is seeded by `initializeResponses`, so a
    // miss means the form was swapped underneath us — writing a partial
    // record (no question_id, no link_id) would break submission.
    return {
      ok: false,
      error: `Question "${input.link_id}" is not part of the open form any more`,
    };
  }
  if (
    !isPathEnabled(
      path,
      getScopedResponses(responses, scope),
      buildLinkIndex(form.questionnaire.questions),
    )
  ) {
    // Accepting the write would look like success and then vanish at
    // submit — `composeBatch` drops disabled questions.
    return {
      ok: false,
      error: `Question "${input.link_id}" is currently disabled by its enable_when conditions and would not be submitted; answer the question it depends on first`,
    };
  }

  const values: ResponseValue[] = [];
  if (structuredSlot?.kind === "ready") {
    const coerced = coerceStructuredFillValue(
      question,
      input.values,
      current,
      structuredSlot.definition,
      subject,
    );
    if (!coerced.ok) return coerced;
    values.push(coerced.value);
  } else {
    const coded =
      question.type === "choice" &&
      !question.answer_option?.length &&
      !!question.answer_value_set;
    for (const raw of input.values) {
      // Objects are the only answer shape for these two; a plain string
      // still reaches `coerceChoice`'s value-set error below.
      if (question.type === "quantity" || (coded && typeof raw === "object")) {
        const coerced = coded
          ? coerceCodedChoice(question, raw)
          : coerceQuantity(question, raw);
        if (!coerced.ok) return coerced;
        values.push(coerced.value);
        continue;
      }
      if (typeof raw === "object") {
        return {
          ok: false,
          error: `Question "${input.link_id}" expects plain values`,
        };
      }
      const coerced = coerceResponseValue(question, raw);
      if (!coerced.ok) return coerced;
      values.push(coerced.value);
    }
  }

  store.set(
    responsesAtom,
    updateResponsesAtPath(responses, scope, {
      [question.id]: {
        values,
        ...(input.note !== undefined && { note: input.note }),
      },
    }),
  );
  // The store's clear-on-edit invariant (`useQuestionResponse` does this
  // for a human edit): a corrected answer must drop the validation error
  // that flagged the old one, or the clinician sees a stale complaint.
  clearQuestionErrorsInState(store.get, store.set, question.id, scope);
  return { ok: true };
}

interface FormQuestionSummary {
  link_id: string;
  text: string;
  type: string;
  /** For a question inside repeating groups: the row this entry describes,
   *  one index per repeating ancestor. Pass it back as `row_path` to
   *  answer that row. */
  row_path?: number[];
  structured_type?: string;
  /** Current answers, including record ids for structured row updates. */
  values?: unknown[];
  required: boolean;
  options?: string[];
  /** `options` with each option's display and code; answer with `value`. */
  option_details?: Pick<AnswerOption, "value" | "display" | "code">[];
  /** Set on a value-set choice (answer with codes from it) and on a
   *  quantity, where it is the unit value set. */
  answer_value_set?: ValueSetConfig;
  /** A quantity's default unit, stored when a write omits one. */
  unit?: Code;
  /** True for a choice question that accepts more than one selection
   *  (`Question.repeats`) — the answer is written as a `values` array in
   *  one `questionnaire.response.set` call, never one call per option. */
  repeats?: boolean;
  answered: boolean;
  /** False while the question's (or an ancestor's) enable_when conditions
   *  are unmet — it is not on the clinician's canvas and a write to it
   *  would be rejected. */
  enabled: boolean;
  enable_when?: EnableWhen[];
  enable_behavior?: "all" | "any";
  /** False when an ancestor group's own conditions are unmet — no amount
   *  of re-evaluating this question's own conditions can fix that. */
  ancestors_enabled: boolean;
  /** The question's helper text, stored as `Question.description`. */
  description?: string;
}

interface FormGroupSummary {
  link_id: string;
  text: string;
  type: "group";
  description?: string;
  /** The group's own position when it sits inside repeating groups. */
  row_path?: number[];
  repeats: boolean;
  /** Current rows of a repeating group; a child `row_path` index equal to
   *  this starts a new row. */
  row_count?: number;
  /** Set on a group a plugin registered (`registeredQuestionGroups`). */
  registered_group_type?: string;
  enabled: boolean;
  ancestors_enabled: boolean;
  enable_when?: EnableWhen[];
  enable_behavior?: "all" | "any";
}

/** Apply one `questionnaire.forms.list` call — the agent's map of the session. */
export function listFormsSummary(
  forms: FillFormEntry[],
  getStore: GetStore,
): ActionRunResult {
  return {
    ok: true,
    data: forms.map((form) => {
      const responses = getStore(form.key)?.get(responsesAtom) ?? {};
      const linkIndex = buildLinkIndex(form.questionnaire.questions);
      const questions: FormQuestionSummary[] = [];
      // A separate list so `questions` keeps meaning "answerable entries".
      const groups: FormGroupSummary[] = [];
      // `ancestorsEnabled` rides down the walk for the same reason
      // `composeBatch` stops descending: a hidden group hides its whole
      // subtree, whatever the children's own conditions say.
      const walk = (
        list: Question[],
        ancestorsEnabled: boolean,
        scope: Record<string, QuestionnaireResponse>,
        rowPath: number[],
      ) => {
        for (const question of list) {
          const enabled =
            ancestorsEnabled &&
            isQuestionEnabledInState(question, scope, linkIndex);
          const response = scope[question.id];
          const conditions = question.enable_when?.length
            ? {
                enable_when: question.enable_when,
                enable_behavior: question.enable_behavior ?? "all",
              }
            : {};
          if (question.type === "group") {
            groups.push({
              link_id: question.link_id,
              text: question.text,
              type: "group",
              ...(question.description
                ? { description: question.description }
                : {}),
              ...(rowPath.length ? { row_path: rowPath } : {}),
              repeats: !!question.repeats,
              ...(question.repeats
                ? { row_count: response?.sub_results?.length ?? 0 }
                : {}),
              // A group only carries a structured_type when a plugin
              // registered it (namespaced `{plugin}.{type}`).
              ...(question.structured_type
                ? { registered_group_type: question.structured_type }
                : {}),
              enabled,
              ancestors_enabled: ancestorsEnabled,
              ...conditions,
            });
          } else {
            const options = question.answer_option?.map(
              (option) => option.value,
            );
            questions.push({
              link_id: question.link_id,
              text: question.text,
              type: question.type,
              ...(rowPath.length ? { row_path: rowPath } : {}),
              ...(question.description
                ? { description: question.description }
                : {}),
              ...(question.structured_type
                ? { structured_type: question.structured_type }
                : {}),
              ...(question.type === "structured"
                ? question.structured_type !== "files"
                  ? {
                      values: structuredClone(
                        response?.values[0]?.value ?? [],
                      ) as unknown[],
                    }
                  : {}
                : {
                    values: (response?.values ?? []).map((v) => v.value),
                  }),
              required: !!question.required,
              ...(options?.length
                ? {
                    options,
                    option_details: question.answer_option!.map(
                      ({ value, display, code }) => ({
                        value,
                        ...(display ? { display } : {}),
                        ...(code ? { code } : {}),
                      }),
                    ),
                  }
                : {}),
              ...(question.answer_value_set
                ? { answer_value_set: question.answer_value_set }
                : {}),
              ...(question.unit ? { unit: question.unit } : {}),
              ...(question.repeats ? { repeats: true } : {}),
              answered: !!response?.values?.some(entryIsAnswered),
              enabled,
              ...conditions,
              ancestors_enabled: ancestorsEnabled,
            });
          }
          const children = question.questions ?? [];
          if (!isRepeatingGroup(question)) {
            walk(children, enabled, scope, rowPath);
            continue;
          }
          // Each row is its own answer set; an empty group still lists its
          // children once so the agent knows which row a first write opens.
          const rows = response?.sub_results ?? [];
          if (rows.length === 0) {
            walk(children, enabled, scope, [...rowPath, 0]);
          }
          rows.forEach((row, index) =>
            walk(children, enabled, { ...scope, ...responseMap(row) }, [
              ...rowPath,
              index,
            ]),
          );
        }
      };
      walk(form.questionnaire.questions, true, responses, []);
      return {
        questionnaire_id: form.key,
        title: form.questionnaire.title,
        questions,
        groups,
      };
    }),
  };
}

/**
 * Registers this fill session's actions and returns what the Scribe mount
 * needs: the descriptors visible in this scope, and an `invoke` bound to
 * it. Only patient-bound sessions register anything — a location/device
 * fill has no patient scope to gate on, so it offers the agent nothing.
 */
export function useFillActions({
  subject,
  forms,
  getStore,
  frozen = false,
}: {
  subject: FillSubject;
  forms: FillFormEntry[];
  getStore: GetStore;
  frozen?: boolean;
}): {
  descriptors: ActionDescriptor[];
  invoke: (actionId: string, input: unknown) => Promise<ActionRunResult>;
} {
  // Registered actions can outlive the render that supplied them. Check
  // the live save state when an asynchronous Scribe result reaches us.
  const frozenRef = useRef(frozen);
  useLayoutEffect(() => {
    frozenRef.current = frozen;
  }, [frozen]);
  const patientId = isPatientBound(subject) ? subject.patientId : undefined;
  const encounterId =
    subject.type === "encounter" ? subject.encounterId : undefined;
  const facilityId = subject.facilityId;
  // Memoized on the primitives: the subject union arrives as a fresh
  // object literal from the route element on every render.
  const scope = useMemo<ActionScope>(
    () => ({ patientId, encounterId }),
    [patientId, encounterId],
  );

  const setResponseDefinition =
    useMemo<ActionDefinition<SetResponseInput> | null>(() => {
      if (!patientId) return null;
      return {
        id: "questionnaire.response.set",
        description:
          "Set a question's answers in the open questionnaire session, addressed by link_id. Diagnosis, symptom, and allergy_intolerance rows are added or updated by id (or code when no id is supplied), preserving omitted rows and saved ids. Send only complete new or changed rows; only those rows are validated. Other answers are replaced. A choice question with answer_value_set (and no options) takes coded objects; a quantity question takes quantity objects. A row_path index equal to a repeating group's row_count adds a row, for plugin-registered groups too. File uploads are not supported.",
        parameters: {
          questionnaire_id: {
            type: "string",
            description: "Target form; defaults to the primary form",
          },
          link_id: {
            type: "string",
            description: "The question's link id",
            required: true,
          },
          row_path: {
            type: "array of number",
            description:
              "For a question inside repeating groups: one 0-based row index per repeating group, outermost first, as forms.list reports it (default: row 0 at every level). An index right after a group's last row starts a new row.",
          },
          values: {
            type: "array of string|number|boolean|object",
            description:
              "One scalar per repeat, or one request object per structured row (time_of_death uses ISO datetime strings). Value-set choice: { code, system, display } per selection, each part non-empty. Quantity: { value: number, unit?: { code, system, display }, coding?: { code, system, display } } per entry; unit defaults to the question's unit and coding to the unit. Date: YYYY-MM-DD; dateTime: YYYY-MM-DDTHH:mm[:ss] with optional timezone; time: HH:mm[:ss]. An empty array leaves diagnosis, symptom, and allergy_intolerance rows unchanged; it clears other answers.",
            required: true,
          },
          note: {
            type: "string",
            description: "Optional note on the response",
          },
        },
        schema: setResponseSchema,
        scope,
        run: (input) =>
          frozenRef.current
            ? { ok: false, error: "The questionnaire is currently being saved" }
            : applySetResponse(input, forms, getStore, {
                subject:
                  encounterId && facilityId
                    ? { type: "encounter", patientId, encounterId, facilityId }
                    : { type: "patient", patientId, facilityId },
                isFrozen: () => frozenRef.current,
              }),
      };
    }, [patientId, encounterId, facilityId, scope, forms, getStore]);

  const listFormsDefinition =
    useMemo<ActionDefinition<ListFormsInput> | null>(() => {
      if (!patientId) return null;
      return {
        id: "questionnaire.forms.list",
        description:
          "List the questionnaires open in this fill session and their questions, with each question's link id, description, type, options, current values, whether it is already answered, and whether it is currently enabled. A question inside a repeating group is listed once per row with its row_path. Structured questions also include structured_type and existing rows, including record ids for updates. A question gated by enable_when also includes its own conditions, enable_behavior, and ancestors_enabled, so a dependent question can be answered in the same turn as its trigger. Choice options come with option_details (value, display, code); value-set choices and quantities include answer_value_set, and quantities their default unit. Each form also lists its groups (link_id, text, description, repeats, row_count for a repeating group, row_path when nested in one, registered_group_type for a plugin-registered group, and the same enablement fields).",
        parameters: {},
        schema: listFormsSchema,
        scope,
        run: () => listFormsSummary(forms, getStore),
      };
    }, [patientId, scope, forms, getStore]);

  useRegisterAction(setResponseDefinition);
  useRegisterAction(listFormsDefinition);

  // Re-list whenever the registry changes: the definitions above register
  // in an effect (so after the first paint), and other parts of the page
  // may register their own later.
  const version = useSyncExternalStore(
    subscribeToActions,
    getActionsVersion,
    getActionsVersion,
  );
  const descriptors = useMemo(() => listActions(scope), [version, scope]);
  const invoke = useCallback(
    (actionId: string, input: unknown) => invokeAction(actionId, input, scope),
    [scope],
  );

  return { descriptors, invoke };
}
