import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { useEffect, useEffectEvent, useState } from "react";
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
  DIAGNOSIS_CLINICAL_STATUS_COLORS,
  DIAGNOSIS_SEVERITY_COLORS,
  DIAGNOSIS_VERIFICATION_STATUS_COLORS,
  Diagnosis,
  DiagnosisRequest,
  DiagnosisSeverity,
} from "@/types/emr/diagnosis/diagnosis";
import diagnosisApi from "@/types/emr/diagnosis/diagnosisApi";
import {
  QuestionnaireResponse,
  ResponseValue,
} from "@/types/questionnaire/form";
import { Question } from "@/types/questionnaire/question";

interface DiagnosisQuestionProps {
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
   * Opens the add diagnosis picker when the question first shows with no
   * diagnoses, on desktop, saving the click. The host sets it where that
   * is the next step, such as a diagnosis form being filled.
   */
  autoOpenAdd?: boolean;
}

const DIAGNOSIS_INITIAL_VALUE: Omit<DiagnosisRequest, "encounter"> = {
  code: { code: "", display: "", system: "" },
  body_site: null,
  clinical_status: "active",
  verification_status: "confirmed",
  severity: "moderate",
  category: "encounter_diagnosis",
  onset: { onset_datetime: dateQueryString(new Date()) },
  dirty: true,
};

function convertToDiagnosisRequest(diagnosis: Diagnosis): DiagnosisRequest {
  return {
    id: diagnosis.id,
    code: diagnosis.code,
    // The API returns `{}` when no site is set; sending that back fails validation.
    body_site: isCodePresent(diagnosis.body_site) ? diagnosis.body_site : null,
    clinical_status: diagnosis.clinical_status,
    verification_status: diagnosis.verification_status,
    severity: diagnosis.severity,
    onset: diagnosis.onset
      ? {
          ...diagnosis.onset,
          // Left out when there is no date: the backend rejects "".
          onset_datetime: diagnosis.onset.onset_datetime
            ? format(new Date(diagnosis.onset.onset_datetime), "yyyy-MM-dd")
            : undefined,
        }
      : undefined,
    recorded_date: diagnosis.recorded_date,
    category: diagnosis.category,
    note: diagnosis.note,
    encounter: diagnosis.encounter,
    created_by: diagnosis.created_by,
    created_date: diagnosis.created_date,
    dirty: false,
  };
}

/**
 * Oldest onset first; one without an onset counts as now. Applied to the
 * diagnoses as they load, never while they're edited, so a changed onset
 * doesn't move its row: it takes its place once saved and loaded again.
 */
function sortByOnset(diagnoses: DiagnosisRequest[]): DiagnosisRequest[] {
  const now = Date.now();
  const time = (diagnosis: DiagnosisRequest) =>
    diagnosis.onset?.onset_datetime
      ? new Date(diagnosis.onset.onset_datetime).getTime()
      : now;
  return [...diagnoses].sort((a, b) => time(a) - time(b));
}

function checkForDuplicateDiagnosis(
  existingDiagnoses: DiagnosisRequest[],
  code: Code,
  t: (key: string) => string,
) {
  if (hasDuplicateClinicalCode(existingDiagnoses, code)) {
    toast.warning(t("diagnosis_already_exist_warning"));
    return true;
  }
  return false;
}

export function DiagnosisQuestion({
  patientId,
  encounterId,
  questionnaireResponse,
  updateQuestionnaireResponseCB,
  initializeQuestionnaireResponseCB,
  disabled,
  autoOpenAdd,
}: DiagnosisQuestionProps) {
  const { t } = useTranslation();

  const isPreview = patientId === "preview";
  const [selectedCategory] = useState<DiagnosisRequest["category"]>(
    "encounter_diagnosis",
  );

  // In the order they're held: sorted as they load, not as they're edited.
  const diagnoses =
    (questionnaireResponse.values?.[0]?.value as DiagnosisRequest[]) || [];
  const { data: patientDiagnoses } = useQuery({
    queryKey: ["diagnoses", patientId, encounterId],
    queryFn: query(diagnosisApi.listDiagnosis, {
      pathParams: { patientId },
      queryParams: {
        encounter: encounterId,
        limit: 100,
        category: "encounter_diagnosis,chronic_condition",
      },
    }),
    enabled: !isPreview,
  });

  // Reconcile fresh server data without reinitializing on clinician edits.
  const initializeResponse = useEffectEvent(() => {
    if (
      patientDiagnoses?.results &&
      (initializeQuestionnaireResponseCB ||
        questionnaireResponse.values.length === 0)
    ) {
      (initializeQuestionnaireResponseCB ?? updateQuestionnaireResponseCB)(
        [
          {
            type: "diagnosis",
            value: sortByOnset(
              patientDiagnoses.results.map(convertToDiagnosisRequest),
            ),
          },
        ],
        questionnaireResponse.question_id,
      );
    }
  });

  useEffect(() => {
    initializeResponse();
  }, [patientDiagnoses]);

  const handleCodeSelect = (code: Code) => {
    if (checkForDuplicateDiagnosis(diagnoses, code, t)) return false;

    const draft = {
      ...DIAGNOSIS_INITIAL_VALUE,
      onset: { onset_datetime: dateQueryString(new Date()) },
      code,
    };
    addNewDiagnosis(code, draft);
    return true;
  };

  const addNewDiagnosis = (code: Code, draft: Partial<DiagnosisRequest>) => {
    const newDiagnoses = [
      ...diagnoses,
      {
        ...draft,
        code,
        category: selectedCategory,
      } as DiagnosisRequest,
    ];

    updateQuestionnaireResponseCB(
      [
        {
          type: "diagnosis",
          value: newDiagnoses,
        },
      ],
      questionnaireResponse.question_id,
    );
  };

  const handleRemoveDiagnosis = (index: number) => {
    const diagnosis = diagnoses[index];
    if (diagnosis.id) {
      // For existing records, update verification status to entered_in_error
      const newDiagnoses = diagnoses.map((d, i) =>
        i === index
          ? {
              ...d,
              verification_status: "entered_in_error" as const,
              dirty: true,
            }
          : d,
      ) as DiagnosisRequest[];
      updateQuestionnaireResponseCB(
        [
          {
            type: "diagnosis",
            value: newDiagnoses,
          },
        ],
        questionnaireResponse.question_id,
      );
    } else {
      // For new records, remove them completely
      const newDiagnoses = diagnoses.filter((_, i) => i !== index);
      updateQuestionnaireResponseCB(
        [
          {
            type: "diagnosis",
            value: newDiagnoses,
          },
        ],
        questionnaireResponse.question_id,
      );
    }
  };

  const handleUpdateDiagnosis = (
    index: number,
    updates: Partial<DiagnosisRequest>,
  ) => {
    const newDiagnoses = diagnoses.map((diagnosis, i) =>
      i === index ? { ...diagnosis, ...updates, dirty: true } : diagnosis,
    );
    updateQuestionnaireResponseCB(
      [
        {
          type: "diagnosis",
          value: newDiagnoses,
        },
      ],
      questionnaireResponse.question_id,
    );
  };

  const addDiagnosisPlaceholder = t("add_diagnosis", {
    count: diagnoses.length + 1,
  });

  const handleReplaceDiagnosisCode = (index: number, code: Code) => {
    const others = diagnoses.filter((_, i) => i !== index);
    if (checkForDuplicateDiagnosis(others, code, t)) return false;
    handleUpdateDiagnosis(index, { code });
    return true;
  };

  const handleAddHistoricalDiagnoses = async (
    selectedDiagnoses: DiagnosisRequest[],
  ) => {
    // Filter out duplicates before adding, also within the selection: past
    // encounters can hold the same code, and unsaved rows are keyed by it.
    const pickedCodes = new Set<string>();
    const nonDuplicateDiagnoses = selectedDiagnoses.filter((diagnosis) => {
      const key = clinicalCodeKey(diagnosis.code);
      if (pickedCodes.has(key)) return false;
      pickedCodes.add(key);
      return !checkForDuplicateDiagnosis(diagnoses, diagnosis.code, t);
    });

    if (nonDuplicateDiagnoses.length === 0) {
      return;
    }

    const newDiagnoses = [
      ...diagnoses,
      ...nonDuplicateDiagnoses.map(({ id: _id, ...diagnosis }) => ({
        ...diagnosis,
        severity: diagnosis.severity ?? "moderate",
        dirty: true,
      })),
    ];
    updateQuestionnaireResponseCB(
      [{ type: "diagnosis", value: newDiagnoses }],
      questionnaireResponse.question_id,
    );
  };

  const history = (compact: boolean) => (
    <HistoricalRecordSelector<DiagnosisRequest>
      title={t("past_diagnoses")}
      structuredTypes={[
        {
          type: t("diagnoses"),
          converter: convertToDiagnosisRequest,
          displayFields: [
            {
              key: "code",
              label: t("diagnosis"),
              render: (code: Code) => code?.display || "-",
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
                    DIAGNOSIS_CLINICAL_STATUS_COLORS[
                      status as keyof typeof DIAGNOSIS_CLINICAL_STATUS_COLORS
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
                    DIAGNOSIS_VERIFICATION_STATUS_COLORS[
                      verification_status as keyof typeof DIAGNOSIS_VERIFICATION_STATUS_COLORS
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
              render: (severity: DiagnosisSeverity | null) => (
                <Badge
                  variant={
                    DIAGNOSIS_SEVERITY_COLORS[
                      severity as keyof typeof DIAGNOSIS_SEVERITY_COLORS
                    ]
                  }
                >
                  {severity ? t(severity) : "-"}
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
          queryKey: ["diagnoses_and_chronic_conditions", patientId],
          queryFn: async (
            limit: number,
            offset: number,
            signal: AbortSignal,
          ) => {
            const response = await query(diagnosisApi.listDiagnosis, {
              pathParams: { patientId },
              queryParams: {
                offset,
                limit,
                exclude_verification_status: "entered_in_error",
                category: "encounter_diagnosis,chronic_condition",
              },
            })({ signal });
            return response;
          },
        },
      ]}
      buttonLabel={t("diagnosis_history")}
      onAddSelected={handleAddHistoricalDiagnoses}
      disableAPI={isPreview}
      disabled={disabled}
      compact={compact}
    />
  );

  return (
    <ConditionQuestionLayout
      kind="diagnosis"
      conditions={diagnoses}
      saved={patientDiagnoses?.results}
      disabled={disabled}
      isPreview={isPreview}
      autoOpenAdd={autoOpenAdd}
      addPlaceholder={addDiagnosisPlaceholder}
      history={history}
      onAdd={handleCodeSelect}
      onUpdate={handleUpdateDiagnosis}
      onRemove={handleRemoveDiagnosis}
      onReplaceCode={handleReplaceDiagnosisCode}
    />
  );
}
