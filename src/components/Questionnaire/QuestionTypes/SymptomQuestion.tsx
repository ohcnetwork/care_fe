import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { useEffect, useEffectEvent } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";

import { HistoricalRecordSelector } from "@/components/HistoricalRecordSelector";
import { ConditionQuestionLayout } from "@/components/Questionnaire/QuestionTypes/condition/ConditionQuestionLayout";
import { hasDuplicateClinicalCode } from "@/components/Questionnaire/QuestionTypes/conditionValidation";

import query from "@/Utils/request/query";
import { dateQueryString, formatName } from "@/Utils/utils";
import { Avatar } from "@/components/Common/Avatar";
import { Code, clinicalCodeKey, isCodePresent } from "@/types/base/code/code";
import {
  SYMPTOM_CLINICAL_STATUS_COLORS,
  SYMPTOM_SEVERITY_COLORS,
  SYMPTOM_VERIFICATION_STATUS_COLORS,
  Symptom,
  SymptomRequest,
} from "@/types/emr/symptom/symptom";
import symptomApi from "@/types/emr/symptom/symptomApi";
import {
  QuestionnaireResponse,
  ResponseValue,
} from "@/types/questionnaire/form";
import { Question } from "@/types/questionnaire/question";

interface SymptomQuestionProps {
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
  question: Question;
  /**
   * Opens the add symptom picker when the question first shows with no
   * symptoms, on desktop, saving the click. The host sets it where that
   * is the next step, such as a symptom form being filled.
   */
  autoOpenAdd?: boolean;
}

const SYMPTOM_INITIAL_VALUE: Omit<SymptomRequest, "encounter"> = {
  code: { code: "", display: "", system: "" },
  body_site: null,
  clinical_status: "active",
  verification_status: "confirmed",
  severity: "moderate",
  category: "problem_list_item",
  onset: { onset_datetime: dateQueryString(new Date()) },
};

function convertToSymptomRequest(symptom: Symptom): SymptomRequest {
  return {
    id: symptom.id,
    code: symptom.code,
    // The API returns `{}` when no site is set; sending that back fails validation.
    body_site: isCodePresent(symptom.body_site) ? symptom.body_site : null,
    clinical_status: symptom.clinical_status,
    verification_status: symptom.verification_status,
    severity: symptom.severity,
    onset: symptom.onset
      ? {
          ...symptom.onset,
          // Left out when there is no date: the backend rejects "".
          onset_datetime: symptom.onset.onset_datetime
            ? format(new Date(symptom.onset.onset_datetime), "yyyy-MM-dd")
            : undefined,
        }
      : undefined,
    recorded_date: symptom.recorded_date,
    note: symptom.note,
    category: symptom.category,
    encounter: symptom.encounter,
    created_date: symptom.created_date,
    updated_date: symptom.updated_date,
    created_by: symptom.created_by,
  };
}

function checkForDuplicateSymptom(
  existingSymptoms: SymptomRequest[],
  code: Code,
  t: (key: string) => string,
) {
  if (hasDuplicateClinicalCode(existingSymptoms, code)) {
    toast.warning(t("symptom_already_exist_warning"));
    return true;
  }
  return false;
}

export function SymptomQuestion({
  patientId,
  questionnaireResponse,
  updateQuestionnaireResponseCB,
  initializeQuestionnaireResponseCB,
  disabled,
  encounterId,
  autoOpenAdd,
}: SymptomQuestionProps) {
  const { t } = useTranslation();

  const isPreview = patientId === "preview";
  const symptoms =
    (questionnaireResponse.values?.[0]?.value as SymptomRequest[]) || [];

  const { data: patientSymptoms } = useQuery({
    queryKey: ["symptoms", patientId, encounterId],
    queryFn: query(symptomApi.listSymptoms, {
      pathParams: { patientId },
      queryParams: {
        limit: 100,
        encounter: encounterId,
      },
    }),
    enabled: !isPreview,
  });

  // Reconcile fresh server data without reinitializing on clinician edits.
  const initializeResponse = useEffectEvent(() => {
    if (
      patientSymptoms?.results &&
      (initializeQuestionnaireResponseCB ||
        questionnaireResponse.values.length === 0)
    ) {
      (initializeQuestionnaireResponseCB ?? updateQuestionnaireResponseCB)(
        [
          {
            type: "symptom",
            value: patientSymptoms.results.map(convertToSymptomRequest),
          },
        ],
        questionnaireResponse.question_id,
      );
    }
  });

  useEffect(() => {
    initializeResponse();
  }, [patientSymptoms]);

  const handleCodeSelect = (code: Code) => {
    if (checkForDuplicateSymptom(symptoms, code, t)) return false;

    const newSymptoms = [
      ...symptoms,
      {
        ...SYMPTOM_INITIAL_VALUE,
        onset: { onset_datetime: dateQueryString(new Date()) },
        code,
      },
    ] as SymptomRequest[];
    updateQuestionnaireResponseCB(
      [{ type: "symptom", value: newSymptoms }],
      questionnaireResponse.question_id,
    );
    return true;
  };

  const handleRemoveSymptom = (index: number) => {
    const symptom = symptoms[index];
    if (symptom.id) {
      // For existing records, update verification status to entered_in_error
      const newSymptoms = symptoms.map((s, i) =>
        i === index
          ? { ...s, verification_status: "entered_in_error" as const }
          : s,
      );
      updateQuestionnaireResponseCB(
        [{ type: "symptom", value: newSymptoms }],
        questionnaireResponse.question_id,
      );
    } else {
      // For new records, remove them completely
      const newSymptoms = symptoms.filter((_, i) => i !== index);
      updateQuestionnaireResponseCB(
        [{ type: "symptom", value: newSymptoms }],
        questionnaireResponse.question_id,
      );
    }
  };

  const handleUpdateSymptom = (
    index: number,
    updates: Partial<SymptomRequest>,
  ) => {
    const newSymptoms = symptoms.map((symptom, i) =>
      i === index ? { ...symptom, ...updates } : symptom,
    );
    updateQuestionnaireResponseCB(
      [{ type: "symptom", value: newSymptoms }],
      questionnaireResponse.question_id,
    );
  };

  const handleReplaceSymptomCode = (index: number, code: Code) => {
    const others = symptoms.filter((_, i) => i !== index);
    if (checkForDuplicateSymptom(others, code, t)) return false;
    handleUpdateSymptom(index, { code });
    return true;
  };

  const handleAddHistoricalSymptoms = async (
    selectedSymptoms: SymptomRequest[],
  ) => {
    // Filter out duplicates before adding, also within the selection: past
    // encounters can hold the same code, and unsaved rows are keyed by it.
    const pickedCodes = new Set<string>();
    const nonDuplicateSymptoms = selectedSymptoms.filter((symptom) => {
      const key = clinicalCodeKey(symptom.code);
      if (pickedCodes.has(key)) return false;
      pickedCodes.add(key);
      return !checkForDuplicateSymptom(symptoms, symptom.code, t);
    });

    if (nonDuplicateSymptoms.length === 0) {
      return;
    }

    const newSymptoms = [
      ...symptoms,
      ...nonDuplicateSymptoms.map(({ id: _id, ...symptom }) => symptom),
    ];
    updateQuestionnaireResponseCB(
      [{ type: "symptom", value: newSymptoms }],
      questionnaireResponse.question_id,
    );
  };

  const addSymptomPlaceholder = t("add_symptom", {
    count: symptoms.length + 1,
  });

  const history = (compact: boolean) => (
    <HistoricalRecordSelector<SymptomRequest>
      title={t("past_symptoms")}
      structuredTypes={[
        {
          type: t("symptoms"),
          displayFields: [
            {
              key: "code",
              label: t("symptom"),
              render: (code: Code) => code?.display || "",
            },
            {
              key: "body_site",
              label: t("body_site"),
              render: (bodySite?: Code | null) =>
                isCodePresent(bodySite) ? bodySite.display : "-",
            },
            {
              key: "clinical_status",
              label: t("status"),
              render: (status: string) => (
                <Badge
                  variant={
                    SYMPTOM_CLINICAL_STATUS_COLORS[
                      status as keyof typeof SYMPTOM_CLINICAL_STATUS_COLORS
                    ]
                  }
                >
                  {t(status)}
                </Badge>
              ),
            },
            {
              key: "verification_status",
              label: t("verification"),
              render: (verification_status: string) => (
                <Badge
                  variant={
                    SYMPTOM_VERIFICATION_STATUS_COLORS[
                      verification_status as keyof typeof SYMPTOM_VERIFICATION_STATUS_COLORS
                    ]
                  }
                >
                  {t(verification_status)}
                </Badge>
              ),
            },
            {
              key: "severity",
              label: t("severity"),
              render: (severity: string) => (
                <Badge
                  variant={
                    SYMPTOM_SEVERITY_COLORS[
                      severity as keyof typeof SYMPTOM_SEVERITY_COLORS
                    ]
                  }
                >
                  {t(severity)}
                </Badge>
              ),
            },
            {
              key: "created_by",
              label: t("recorded_by"),
              render: (created_by) => (
                <div className="flex items-center gap-2">
                  <Avatar
                    imageUrl={created_by?.profile_picture_url}
                    name={formatName(created_by, true)}
                    className="size-6"
                  />
                  <span className="text-sm truncate">
                    {formatName(created_by)}
                  </span>
                </div>
              ),
            },
            {
              key: "onset",
              label: t("onset_date"),
              render: (onset) =>
                onset?.onset_datetime
                  ? format(new Date(onset.onset_datetime), "dd MMM yyyy")
                  : "",
            },
          ],
          expandableFields: [
            {
              key: "note",
              label: t("notes"),
              render: (note) => note,
            },
          ],
          queryKey: ["symptoms", patientId],
          queryFn: async (
            limit: number,
            offset: number,
            signal: AbortSignal,
          ) => {
            const response = await query(symptomApi.listSymptoms, {
              pathParams: { patientId },
              queryParams: {
                offset,
                limit,
                exclude_verification_status: "entered_in_error",
              },
            })({ signal });
            return response;
          },
          converter: convertToSymptomRequest,
        },
      ]}
      buttonLabel={t("symptom_history")}
      onAddSelected={handleAddHistoricalSymptoms}
      disableAPI={isPreview}
      disabled={disabled}
      compact={compact}
    />
  );

  return (
    <ConditionQuestionLayout
      kind="symptom"
      conditions={symptoms}
      saved={patientSymptoms?.results}
      disabled={disabled}
      isPreview={isPreview}
      autoOpenAdd={autoOpenAdd}
      addPlaceholder={addSymptomPlaceholder}
      history={history}
      onAdd={handleCodeSelect}
      onUpdate={handleUpdateSymptom}
      onRemove={handleRemoveSymptom}
      onReplaceCode={handleReplaceSymptomCode}
    />
  );
}
