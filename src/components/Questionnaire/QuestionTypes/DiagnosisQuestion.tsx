import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import {
  useEffect,
  useEffectEvent,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";

import { HistoricalRecordSelector } from "@/components/HistoricalRecordSelector";
import { QuestionHeaderAction } from "@/components/Questionnaire/QuestionHeaderAction";
import { hasDuplicateClinicalCode } from "@/components/Questionnaire/QuestionTypes/conditionValidation";
import { AddDiagnosisField } from "@/components/Questionnaire/QuestionTypes/diagnosis/AddDiagnosisTrigger";
import { DiagnosisQuestionMobile } from "@/components/Questionnaire/QuestionTypes/diagnosis/DiagnosisQuestionMobile";
import { DiagnosisQuestionTable } from "@/components/Questionnaire/QuestionTypes/diagnosis/DiagnosisQuestionTable";
import { diagnosisKey } from "@/components/Questionnaire/QuestionTypes/diagnosis/diagnosisDisplay";
import ValueSetSelect from "@/components/Questionnaire/ValueSetSelect";

import useBreakpoints from "@/hooks/useBreakpoints";

import query from "@/Utils/request/query";
import { dateQueryString, formatName } from "@/Utils/utils";
import { Avatar } from "@/components/Common/Avatar";
import { Code, isCodePresent } from "@/types/base/code/code";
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
          onset_datetime: diagnosis.onset.onset_datetime
            ? format(new Date(diagnosis.onset.onset_datetime), "yyyy-MM-dd")
            : "",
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

/** Focus in a field, or in an open dialog or popup: someone is busy there. */
function isBusyElsewhere() {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement)) return false;
  // A popup that is closing (such as the questionnaire picker that just
  // added this form) is done with.
  if (active.closest("[data-closed], [data-ending-style]")) return false;
  return (
    active.isContentEditable ||
    active.matches("input, textarea, select") ||
    !!active.closest('[role="dialog"], [role="alertdialog"]')
  );
}

function checkForDuplicateDiagnosis(
  existingDiagnoses: DiagnosisRequest[],
  newDiagnosis: Pick<DiagnosisRequest, "code"> | Code,
  t: (key: string) => string,
) {
  const codeToCheck = "code" in newDiagnosis ? newDiagnosis.code : newDiagnosis;
  const codeValue =
    typeof codeToCheck === "string" ? codeToCheck : codeToCheck.code;

  if (hasDuplicateClinicalCode(existingDiagnoses, codeValue)) {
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
  // A row added on desktop opens its body site picker, the field most often set.
  const [openSiteFor, setOpenSiteFor] = useState<string | null>(null);
  // On mobile, the diagnosis open in the card drawer; adding one opens it.
  const [cardKey, setCardKey] = useState<string | null>(null);
  const isMobile = useBreakpoints({ default: true, md: false });
  const addSearchId = useId();
  const [addOpen, setAddOpen] = useState(false);

  // Sort diagnoses by date
  const sortedDiagnoses = useMemo(() => {
    const diagnoses =
      (questionnaireResponse.values?.[0]?.value as DiagnosisRequest[]) || [];
    return [...diagnoses].sort((a, b) => {
      const dateA = a.onset?.onset_datetime
        ? new Date(a.onset.onset_datetime)
        : new Date();
      const dateB = b.onset?.onset_datetime
        ? new Date(b.onset.onset_datetime)
        : new Date();
      return dateA.getTime() - dateB.getTime();
    });
  }, [questionnaireResponse.values]);
  // The add picker marks these "Already added": the codes a pick would
  // duplicate (an entered-in-error diagnosis can be added again).
  const addedCodes = useMemo(
    () =>
      new Set(
        sortedDiagnoses
          .filter((d) => d.verification_status !== "entered_in_error")
          .map((d) => d.code.code),
      ),
    [sortedDiagnoses],
  );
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
            value: patientDiagnoses.results.map(convertToDiagnosisRequest),
          },
        ],
        questionnaireResponse.question_id,
      );
    }
  });

  useEffect(() => {
    initializeResponse();
  }, [patientDiagnoses]);

  // Decided once, when the encounter's diagnoses have loaded: an empty
  // question opens its add picker, unless someone is busy elsewhere.
  const autoOpenDecided = useRef(false);
  const autoOpen = useEffectEvent(() => {
    if (autoOpenDecided.current || !patientDiagnoses) return;
    autoOpenDecided.current = true;
    if (!autoOpenAdd || disabled || isMobile || isPreview) return;
    if (patientDiagnoses.results.length > 0 || sortedDiagnoses.length > 0) {
      return;
    }
    if (isBusyElsewhere()) return;
    const trigger = document.getElementById(addSearchId);
    if (!trigger) return;
    // A form added at the end of the page may be out of view.
    const { top, bottom } = trigger.getBoundingClientRect();
    if (top < 0 || bottom > window.innerHeight) {
      trigger.scrollIntoView({ block: "center" });
    }
    setAddOpen(true);
  });
  useEffect(() => {
    // After this frame, so a picker that just added the form has let go.
    const frame = requestAnimationFrame(() => autoOpen());
    return () => cancelAnimationFrame(frame);
  }, [patientDiagnoses]);

  const handleCodeSelect = (code: Code) => {
    if (checkForDuplicateDiagnosis(sortedDiagnoses, code, t)) return;

    const draft = {
      ...DIAGNOSIS_INITIAL_VALUE,
      onset: { onset_datetime: dateQueryString(new Date()) },
      code,
    };
    addNewDiagnosis(code, draft);

    // Desktop opens the new row's body site picker; mobile opens its card.
    const key = diagnosisKey({ ...draft, code } as DiagnosisRequest);
    if (isMobile) {
      setCardKey(key);
    } else {
      setOpenSiteFor(key);
    }
  };

  const addNewDiagnosis = (code: Code, draft: Partial<DiagnosisRequest>) => {
    const newDiagnoses = [
      ...sortedDiagnoses,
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
    const diagnosis = sortedDiagnoses[index];
    if (diagnosis.id) {
      // For existing records, update verification status to entered_in_error
      const newDiagnoses = sortedDiagnoses.map((d, i) =>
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
      const newDiagnoses = sortedDiagnoses.filter((_, i) => i !== index);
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
    const newDiagnoses = sortedDiagnoses.map((diagnosis, i) =>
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

  // Rows are sorted by onset, so a row finds its saved record by id.
  const rowDisabled = (index: number) => {
    if (disabled) return true;
    const id = sortedDiagnoses[index]?.id;
    return (
      !!id &&
      patientDiagnoses?.results.find((saved) => saved.id === id)
        ?.verification_status === "entered_in_error"
    );
  };

  const addDiagnosisPlaceholder = t("add_diagnosis", {
    count: sortedDiagnoses.length + 1,
  });

  const handleAddHistoricalDiagnoses = async (
    selectedDiagnoses: DiagnosisRequest[],
  ) => {
    // Filter out duplicates before adding, also within the selection: past
    // encounters can hold the same code, and unsaved rows are keyed by it.
    const pickedCodes = new Set<string>();
    const nonDuplicateDiagnoses = selectedDiagnoses.filter((diagnosis) => {
      if (pickedCodes.has(diagnosis.code.code)) return false;
      pickedCodes.add(diagnosis.code.code);
      return !checkForDuplicateDiagnosis(sortedDiagnoses, diagnosis, t);
    });

    if (nonDuplicateDiagnoses.length === 0) {
      return;
    }

    const newDiagnoses = [
      ...sortedDiagnoses,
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

  const history = (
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
      compact={isMobile}
    />
  );

  return (
    <div className="min-w-0 w-full space-y-4">
      {/* Desktop puts it in the question's title row; mobile beside the
          add field. */}
      {!isMobile && <QuestionHeaderAction>{history}</QuestionHeaderAction>}

      {isMobile ? (
        <DiagnosisQuestionMobile
          diagnoses={sortedDiagnoses}
          rowDisabled={rowDisabled}
          disabled={disabled}
          openKey={cardKey}
          onOpenKeyChange={setCardKey}
          onUpdate={handleUpdateDiagnosis}
          onRemove={handleRemoveDiagnosis}
          addPlaceholder={addDiagnosisPlaceholder}
          addAction={history}
          addedCodes={addedCodes}
          onAdd={handleCodeSelect}
        />
      ) : (
        <>
          {sortedDiagnoses.length > 0 && (
            <DiagnosisQuestionTable
              diagnoses={sortedDiagnoses}
              rowDisabled={rowDisabled}
              openSiteFor={openSiteFor}
              onSiteOpenHandled={() => setOpenSiteFor(null)}
              onUpdate={handleUpdateDiagnosis}
              onRemove={handleRemoveDiagnosis}
              onLeave={() =>
                document
                  .getElementById(addSearchId)
                  ?.querySelector("input")
                  ?.focus()
              }
            />
          )}
          <ValueSetSelect
            system="system-condition-code"
            placeholder={addDiagnosisPlaceholder}
            onSelect={handleCodeSelect}
            open={addOpen}
            onOpenChange={setAddOpen}
            disabled={disabled}
            // The add field is the search: typing in it lists the matches
            // under it.
            searchField={(input) => (
              <AddDiagnosisField id={addSearchId}>{input}</AddDiagnosisField>
            )}
            addedCodes={addedCodes}
            enterHintKey="diagnosis_add_enter_hint"
          />
        </>
      )}
    </div>
  );
}
