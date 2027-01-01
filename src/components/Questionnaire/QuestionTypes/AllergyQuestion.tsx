import { useQuery } from "@tanstack/react-query";
import i18next from "i18next";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";

import { AllergyQuestionMobile } from "@/components/Questionnaire/QuestionTypes/allergy/AllergyQuestionMobile";
import { AllergyQuestionTable } from "@/components/Questionnaire/QuestionTypes/allergy/AllergyQuestionTable";
import {
  ROW_FLASH_MS,
  allergyKey,
  findDuplicateAllergy,
} from "@/components/Questionnaire/QuestionTypes/allergy/allergyFields";
import { AddConditionField } from "@/components/Questionnaire/QuestionTypes/condition/AddConditionTrigger";
import { isBusyElsewhere } from "@/components/Questionnaire/QuestionTypes/condition/ConditionQuestionLayout";
import ValueSetSelect from "@/components/Questionnaire/ValueSetSelect";

import useBreakpoints from "@/hooks/useBreakpoints";

import query from "@/Utils/request/query";
import { dateQueryString } from "@/Utils/utils";
import { type Code } from "@/types/base/code/code";
import type {
  AllergyIntolerance,
  AllergyIntoleranceRequest,
} from "@/types/emr/allergyIntolerance/allergyIntolerance";
import allergyIntoleranceApi from "@/types/emr/allergyIntolerance/allergyIntoleranceApi";
import type { QuestionValidationError } from "@/types/questionnaire/batch";
import type {
  QuestionnaireResponse,
  ResponseValue,
} from "@/types/questionnaire/form";

interface AllergyQuestionProps {
  patientId: string;
  encounterId: string;
  questionnaireResponse: QuestionnaireResponse;
  updateQuestionnaireResponseCB: (
    values: ResponseValue[],
    questionId: string,
    note?: string,
  ) => void;
  initializeQuestionnaireResponseCB?: (values: ResponseValue[]) => void;
  disabled?: boolean;
  errors?: QuestionValidationError[];
  /** Opens the add search when the question first shows with no rows, on
   *  desktop, as the diagnosis question does. */
  autoOpenAdd?: boolean;
}

/** Submit validation: every allergy being recorded needs a category. */
export function validateAllergyQuestion(
  allergies: AllergyIntoleranceRequest[],
  questionId: string,
): QuestionValidationError[] {
  return allergies.flatMap((allergy, index) =>
    allergy.category || allergy.verification_status === "entered_in_error"
      ? []
      : [
          {
            question_id: questionId,
            error: i18next.t("allergy_category_required"),
            type: "validation_error",
            field_key: "category",
            index,
          },
        ],
  );
}

function toRequest(allergy: AllergyIntolerance): AllergyIntoleranceRequest {
  return {
    id: allergy.id,
    code: allergy.code,
    clinical_status: allergy.clinical_status,
    verification_status: allergy.verification_status,
    category: allergy.category,
    criticality: allergy.criticality,
    last_occurrence: allergy.last_occurrence
      ? dateQueryString(new Date(allergy.last_occurrence))
      : undefined,
    note: allergy.note,
    encounter: allergy.encounter,
  };
}

/**
 * The allergy question, laid out and worked as the diagnosis question: on
 * desktop a table whose active row shows its note, above an add field that
 * is also the search; on mobile a list whose rows open as cards. Picking a
 * substance adds its row at once; the row then asks for its category (no
 * category is assumed).
 */
export function AllergyQuestion({
  questionnaireResponse,
  updateQuestionnaireResponseCB,
  initializeQuestionnaireResponseCB,
  disabled,
  patientId,
  encounterId,
  errors,
  autoOpenAdd,
}: AllergyQuestionProps) {
  const { t } = useTranslation();
  const allergies =
    (questionnaireResponse.values?.[0]?.value as AllergyIntoleranceRequest[]) ||
    [];
  const questionId = questionnaireResponse.question_id;
  const isMobile = useBreakpoints({ default: true, md: false });
  const isPreview = patientId === "preview";
  const [highlightKey, setHighlightKey] = useState<string | null>(null);
  const clearHighlight = useCallback(() => setHighlightKey(null), []);
  const [cardKey, setCardKey] = useState<string | null>(null);
  const addSearchId = useId();
  const [addOpen, setAddOpen] = useState(false);
  // An allergy picked again lights up its row instead of adding another.
  const [flash, setFlash] = useState<{ key: string; name: string } | null>(
    null,
  );
  useEffect(() => {
    if (!flash) return;
    const timer = setTimeout(() => setFlash(null), ROW_FLASH_MS);
    return () => clearTimeout(timer);
  }, [flash]);

  const { data: patientAllergies } = useQuery({
    queryKey: ["allergies", patientId],
    queryFn: query(allergyIntoleranceApi.getAllergy, {
      pathParams: { patientId },
      queryParams: { limit: 100 },
    }),
    enabled: !isPreview,
  });
  const saved = patientAllergies?.results;

  // Reconcile fresh server data without reinitializing on clinician edits.
  const initializeResponse = useEffectEvent(() => {
    if (
      saved &&
      (initializeQuestionnaireResponseCB ||
        questionnaireResponse.values.length === 0)
    ) {
      (initializeQuestionnaireResponseCB ?? updateQuestionnaireResponseCB)(
        [{ type: "allergy_intolerance", value: saved.map(toRequest) }],
        questionId,
      );
    }
  });
  useEffect(() => {
    initializeResponse();
  }, [saved]);

  // Decided once, when the patient's records have loaded: an empty
  // question opens its add search, unless someone is busy elsewhere.
  const autoOpenDecided = useRef(false);
  const autoOpen = useEffectEvent(() => {
    if (autoOpenDecided.current || !saved) return;
    autoOpenDecided.current = true;
    if (!autoOpenAdd || disabled || isMobile) return;
    if (saved.length > 0 || allergies.length > 0) return;
    if (isBusyElsewhere()) return;
    const trigger = document.getElementById(addSearchId);
    if (!trigger) return;
    const { top, bottom } = trigger.getBoundingClientRect();
    if (top < 0 || bottom > window.innerHeight) {
      trigger.scrollIntoView({ block: "center" });
    }
    setAddOpen(true);
  });
  useEffect(() => {
    const frame = requestAnimationFrame(() => autoOpen());
    return () => cancelAnimationFrame(frame);
  }, [saved]);

  const write = (next: AllergyIntoleranceRequest[]) =>
    updateQuestionnaireResponseCB(
      [{ type: "allergy_intolerance", value: next }],
      questionId,
    );

  // The add search marks these "Already added" (a record entered in error
  // can be added again).
  const addedCodes = useMemo(
    () =>
      new Set(
        allergies
          .filter((a) => a.verification_status !== "entered_in_error")
          .map((a) => a.code.code),
      ),
    [allergies],
  );

  const add = (code: Code) => {
    if (disabled) return;
    const duplicate = findDuplicateAllergy(allergies, code);
    if (duplicate) {
      setFlash({ key: allergyKey(duplicate), name: duplicate.code.display });
      return;
    }
    write([
      ...allergies,
      {
        code,
        clinical_status: "active",
        verification_status: "confirmed",
        criticality: "low",
        encounter: encounterId,
      },
    ]);
    const key = allergyKey({ code });
    if (isMobile) setCardKey(key);
    else setHighlightKey(key);
  };

  const update = (index: number, updates: Partial<AllergyIntoleranceRequest>) =>
    write(
      allergies.map((allergy, at) =>
        at === index ? { ...allergy, ...updates } : allergy,
      ),
    );

  const remove = (index: number) => {
    if (allergies[index].id) {
      update(index, { verification_status: "entered_in_error" });
    } else {
      write(allergies.filter((_, at) => at !== index));
    }
  };

  // Rows may be reordered, so a row finds its saved record by id.
  const rowDisabled = (index: number) => {
    if (disabled) return true;
    const id = allergies[index]?.id;
    return (
      !!id &&
      saved?.find((record) => record.id === id)?.verification_status ===
        "entered_in_error"
    );
  };
  const categoryMissing = (index: number) =>
    !!errors?.some(
      (error) =>
        error.question_id === questionId &&
        error.field_key === "category" &&
        error.index === index,
    );

  const addPlaceholder = t("add_allergy", { count: allergies.length + 1 });
  const flashKey = flash?.key ?? null;
  const announcement = (
    <p aria-live="polite" className="sr-only">
      {flash && t("allergy_already_added", { allergy: flash.name })}
    </p>
  );

  if (isMobile) {
    return (
      <div className="w-full min-w-0">
        {announcement}
        <AllergyQuestionMobile
          allergies={allergies}
          rowDisabled={rowDisabled}
          categoryMissing={categoryMissing}
          disabled={disabled}
          openKey={cardKey}
          onOpenKeyChange={setCardKey}
          flashKey={flashKey}
          onUpdate={update}
          onRemove={remove}
          addPlaceholder={addPlaceholder}
          addedCodes={addedCodes}
          onAdd={add}
        />
      </div>
    );
  }

  return (
    <div className="w-full min-w-0 space-y-4">
      {announcement}
      {allergies.length > 0 && (
        <AllergyQuestionTable
          allergies={allergies}
          rowDisabled={rowDisabled}
          categoryMissing={categoryMissing}
          flashKey={flashKey}
          highlightKey={highlightKey}
          onHighlightHandled={clearHighlight}
          onUpdate={update}
          onRemove={remove}
          onLeave={() =>
            document
              .getElementById(addSearchId)
              ?.querySelector("input")
              ?.focus()
          }
        />
      )}
      <ValueSetSelect
        system="system-allergy-code"
        placeholder={addPlaceholder}
        onSelect={add}
        open={addOpen}
        onOpenChange={setAddOpen}
        disabled={disabled}
        searchField={(input) => (
          <AddConditionField id={addSearchId}>{input}</AddConditionField>
        )}
        addedCodes={addedCodes}
        enterHintKey="condition_add_enter_hint"
      />
    </div>
  );
}
