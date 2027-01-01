import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { t } from "i18next";
import { AlertTriangle, BookmarkIcon, NotebookPen } from "lucide-react";
import { useEffect, useEffectEvent, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { useQueryParams } from "@/lib/router/queryParams";
import { questionnaireFillSearch } from "@/lib/router/search/questionnaire";

import { Indicator } from "@/components/ui/indicator";
import { Label } from "@/components/ui/label";
import { Markdown } from "@/components/ui/markdown";

import ConfirmActionDialog from "@/components/Common/ConfirmActionDialog";
import {
  preloadRichTextEditor,
  RichTextEditor,
} from "@/components/Common/RichTextEditor";
import { HistoricalRecordSelector } from "@/components/HistoricalRecordSelector";
import { DosageInstructionList } from "@/components/Medicine/DosageInstructionList";
import {
  formatDoseQuantity,
  formatDuration,
  formatFrequency,
} from "@/components/Medicine/utils";
import { AddToTemplateDialog } from "@/components/Questionnaire/AddToTemplateDialog";
import { QuestionHeaderAction } from "@/components/Questionnaire/QuestionHeaderAction";
import { inferDoseUnit } from "@/components/Questionnaire/QuestionTypes/doseUnits";
import { MedicationRequestDesktop } from "@/components/Questionnaire/QuestionTypes/medication-request-desktop/MedicationRequestDesktop";
import { MedicationRequestMobile } from "@/components/Questionnaire/QuestionTypes/medication-request-mobile/MedicationRequestMobile";
import {
  applyRequesterToNewRows,
  copySavedDosageSteps,
  getCopiedPeriodIssue,
  hasFrequency,
  hasValidDose,
  isDoseRangeReversed,
  newRowKey,
  savedRangeAsDuration,
  templateMedications,
  templateMetaForRanges,
} from "@/components/Questionnaire/QuestionTypes/medicationRequestUtils";

import useAuthUser from "@/hooks/useAuthUser";
import useBreakpoints from "@/hooks/useBreakpoints";

import { Avatar } from "@/components/Common/Avatar";
import { FormattedDosage } from "@/components/Medicine/FormattedDosage";
import { useCurrentFacilitySilently } from "@/pages/Facility/utils/useCurrentFacility";
import { Code } from "@/types/base/code/code";
import {
  displayMedicationName,
  getOrderRangeErrors,
  getTimingBounds,
  MedicationRequestCreate,
  MedicationRequestDosageInstruction,
  MedicationRequestRead,
  MedicationRequestTemplateSpec,
  parseMedicationStringToRequest,
  validateTimingBounds,
} from "@/types/emr/medicationRequest/medicationRequest";
import medicationRequestApi from "@/types/emr/medicationRequest/medicationRequestApi";
import { MedicationStatementRead } from "@/types/emr/medicationStatement";
import medicationStatementApi from "@/types/emr/medicationStatement/medicationStatementApi";
import { PrescriptionStatus } from "@/types/emr/prescription/prescription";
import prescriptionApi from "@/types/emr/prescription/prescriptionApi";
import { ProductKnowledgeBase } from "@/types/inventory/productKnowledge/productKnowledge";
import productKnowledgeApi from "@/types/inventory/productKnowledge/productKnowledgeApi";
import { QuestionValidationError } from "@/types/questionnaire/batch";
import {
  QuestionnaireResponse,
  ResponseValue,
} from "@/types/questionnaire/form";
import { QuestionnaireResponseTemplateReadSpec } from "@/types/questionnaire/questionnaireResponseTemplate";
import { questionnaireResponseTemplateApi } from "@/types/questionnaire/questionnaireResponseTemplateApi";
import { validateFields } from "@/types/questionnaire/validation";
import { UserReadMinimal } from "@/types/user/user";
import mutate from "@/Utils/request/mutate";
import query from "@/Utils/request/query";
import { formatName } from "@/Utils/utils";

import { filterStructuredQuestionnaireSlugs } from "@/components/Questionnaire/data/StructuredFormData";
import ManageResponseTemplatesSheet from "@/components/Questionnaire/ManageResponseTemplatesSheet";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Question } from "@/types/questionnaire/question";

/**
 * A dose with its amount still to be typed (a new medicine starts with only
 * its form's unit) isn't a dose the server can keep: a template leaves it
 * out, as it does a dose never entered.
 */
function withoutEmptyDose(
  instruction: MedicationRequestDosageInstruction,
): MedicationRequestDosageInstruction {
  const doseAndRate = instruction.dose_and_rate;
  if (!doseAndRate?.dose_quantity || doseAndRate.dose_quantity.value) {
    return instruction;
  }
  const { dose_and_rate: _, ...rest } = instruction;
  return doseAndRate.dose_range
    ? { ...rest, dose_and_rate: { ...doseAndRate, dose_quantity: undefined } }
    : rest;
}

/**
 * Builds a medication object suitable for storing in a template.
 * Converts internal representations to template-friendly format.
 */
export function buildMedicationForTemplate(
  medication: MedicationRequestCreate,
): Record<string, unknown> {
  const medicationForTemplate: Record<string, unknown> = {
    ...medication,
    // A saved order's range is how long a step lasts; a template's, applied,
    // days of the new order. A new order's ranges are already days of it.
    dosage_instruction: medication.dosage_instruction.map(
      ({ legacy_taper_dose: _, ...instruction }) =>
        withoutEmptyDose(
          medication.id ? savedRangeAsDuration(instruction) : instruction,
        ),
    ),
    requested_product: medication.requested_product_internal?.slug || undefined,
  };

  // Handle medication field based on whether we have a product slug
  if (medication.requested_product) {
    delete medicationForTemplate.medication;
  } else if (medication.medication?.code) {
    medicationForTemplate.medication = medication.medication;
  } else {
    delete medicationForTemplate.medication;
  }

  // Remove internal objects that shouldn't be stored in templates
  delete medicationForTemplate.requested_product_internal;
  delete medicationForTemplate.id;
  delete medicationForTemplate.dispense_status;
  delete medicationForTemplate.unconfirmed_period_indexes;
  delete medicationForTemplate.row_key;

  return medicationForTemplate;
}

/**
 * Indexes of the dosage instructions with fixed start/end dates. Such dates
 * take precedence over `authored_on`, so when they come from a past order or a
 * template they may already be over: the prescriber must confirm them.
 */
function getPeriodBoundIndexes(
  instructions: MedicationRequestDosageInstruction[],
): number[] {
  return instructions.flatMap((instruction, i) =>
    getTimingBounds(instruction.timing?.repeat)?.type === "period" ? [i] : [],
  );
}

/**
 * Fetches product knowledge by slug and builds a medication request.
 * Accepts template medication specs and returns a full MedicationRequestCreate.
 */
async function fetchProductAndBuildMedication(
  med: MedicationRequestTemplateSpec,
  currentUser: UserReadMinimal,
): Promise<MedicationRequestCreate> {
  let productKnowledge: ProductKnowledgeBase | undefined;

  // Templates store SLUG in requested_product (not UUID)
  const requestedProduct =
    typeof med.requested_product === "string"
      ? med.requested_product
      : undefined;

  if (requestedProduct) {
    try {
      productKnowledge = await query(
        productKnowledgeApi.retrieveProductKnowledge,
        {
          pathParams: { slug: requestedProduct },
        },
      )({ signal: new AbortController().signal });
    } catch (error) {
      console.warn(
        `Failed to fetch product knowledge for slug: ${requestedProduct}`,
        error,
      );
    }
  }

  // Use product knowledge ID (UUID) for the actual medication request
  const productId = productKnowledge?.id;
  const dosageInstruction = med.dosage_instruction ?? [
    { as_needed_boolean: false },
  ];

  return {
    ...med,
    id: undefined,
    dispense_status: undefined,
    do_not_perform: med.do_not_perform ?? false,
    dosage_instruction: dosageInstruction,
    unconfirmed_period_indexes: getPeriodBoundIndexes(dosageInstruction),
    authored_on: new Date().toISOString(),
    requester: currentUser,
    requested_product: productId,
    requested_product_internal: productKnowledge,
    dirty: true, // Mark as dirty so it gets sent to the API
  };
}

interface MedicationRequestQuestionProps {
  patientId: string;
  questionnaireResponse: QuestionnaireResponse;
  updateQuestionnaireResponseCB: (
    values: ResponseValue[],
    questionId: string,
    note?: string,
  ) => void;
  initializeQuestionnaireResponseCB?: (values: ResponseValue[]) => void;
  disabled?: boolean;
  encounterId: string;
  errors?: QuestionValidationError[];
  questionnaireId?: string;
  questionnaireSlug?: string;
  question: Question;
  /** Open the add picker on load while nothing is prescribed (desktop). */
  autoOpenAdd?: boolean;
}

const MEDICATION_REQUEST_FIELDS = {
  DOSAGE: {
    key: "dosage_instruction.dose",
    required: true,
    validate: (value: unknown) =>
      hasValidDose(value as MedicationRequestCreate["dosage_instruction"][0]),
  },
  FREQUENCY: {
    key: "dosage_instruction.frequency",
    required: true,
    validate: (value: unknown) =>
      hasFrequency(value as MedicationRequestCreate["dosage_instruction"][0]),
  },
  DURATION: {
    key: "dosage_instruction.duration",
    required: false,
    validate: (value: unknown) => {
      const dosageInstruction =
        value as MedicationRequestCreate["dosage_instruction"][0];
      const bounds = getTimingBounds(dosageInstruction?.timing?.repeat);
      // Duration is optional — only validate the contents of a bound that was
      // actually set (range low <= high, period start <= end, etc.).
      if (!bounds) return true;
      const error = validateTimingBounds(bounds);
      return error ? t(error) : true;
    },
  },
} as const;

/** Index of the first medication whose copied dates need the prescriber. */
function findFirstCopiedPeriodIssue(
  medications: MedicationRequestCreate[],
): number {
  return medications.findIndex((medication) =>
    medication.dosage_instruction.some(
      (_, dosageIdx) => getCopiedPeriodIssue(medication, dosageIdx) !== null,
    ),
  );
}

/** Where to take the prescriber after copies are appended at `start`: the
 *  first copy whose dates need them, else the latest one added. */
function copiedRowToReview(
  start: number,
  copies: MedicationRequestCreate[],
): number {
  const issue = findFirstCopiedPeriodIssue(copies);
  return start + (issue >= 0 ? issue : copies.length - 1);
}

export function validateMedicationRequestQuestion(
  values: MedicationRequestCreate[],
  questionId: string,
): QuestionValidationError[] {
  return values.reduce((errors: QuestionValidationError[], value, index) => {
    // Skip validation for medications marked as entered_in_error
    if (value.status === "entered_in_error") return errors;

    if (!value.dosage_instruction.length) {
      return [
        ...errors,
        {
          question_id: questionId,
          error: t("field_required"),
          type: "validation_error",
          field_key: "dosage_instruction",
          index,
        },
      ];
    }

    // A new order's ranges are saved as what they mean; some can't be.
    const rangeErrors = value.id ? [] : getOrderRangeErrors(value);

    // Validate each dosage instruction
    const dosageErrors = value.dosage_instruction.flatMap(
      (dosageInstruction, dosageIdx) => {
        const keyPrefix = `dosage_instruction[${dosageIdx}]`;

        const fieldErrors = validateFields(
          {
            [`${keyPrefix}.dose`]: dosageInstruction,
            [`${keyPrefix}.frequency`]: dosageInstruction,
            [`${keyPrefix}.duration`]: dosageInstruction,
          },
          questionId,
          {
            DOSAGE: {
              ...MEDICATION_REQUEST_FIELDS.DOSAGE,
              key: `${keyPrefix}.dose`,
            },
            FREQUENCY: {
              ...MEDICATION_REQUEST_FIELDS.FREQUENCY,
              key: `${keyPrefix}.frequency`,
            },
            DURATION: {
              ...MEDICATION_REQUEST_FIELDS.DURATION,
              key: `${keyPrefix}.duration`,
            },
          },
          index,
        );

        // An old taper copied in has no dose yet: say what it was.
        const taper = dosageInstruction.legacy_taper_dose;
        const taperError =
          taper &&
          t("legacy_dose_taper_reenter", {
            start: formatDoseQuantity(taper.low),
            end: formatDoseQuantity(taper.high),
          });
        const errorsForInstruction = fieldErrors.map((error) =>
          // Duration carries a specific "why it's invalid" message; the
          // required dose/frequency fields read as a plain required error.
          error.field_key?.endsWith(".duration")
            ? error
            : taperError && error.field_key === `${keyPrefix}.dose`
              ? {
                  ...error,
                  error: taperError,
                  msg: t("medication_field_error", {
                    medication: displayMedicationName(value),
                    error: taperError,
                  }),
                }
              : { ...error, error: t("field_required") },
        );

        // A range given the wrong way round ("4–1 tablets"). Orders already
        // saved can't be edited here, so they don't block the form.
        const doseKey = `${keyPrefix}.dose`;
        if (
          !value.id &&
          isDoseRangeReversed(dosageInstruction.dose_and_rate?.dose_range) &&
          !errorsForInstruction.some((e) => e.field_key === doseKey)
        ) {
          errorsForInstruction.push({
            question_id: questionId,
            error: t("dose_range_reversed"),
            msg: t("medication_field_error", {
              medication: displayMedicationName(value),
              error: t("dose_range_reversed"),
            }),
            type: "validation_error",
            field_key: doseKey,
            index,
          });
        }

        const durationKey = `${keyPrefix}.duration`;
        const rangeError = rangeErrors[dosageIdx];
        const periodIssue =
          rangeError ?? getCopiedPeriodIssue(value, dosageIdx);
        if (
          periodIssue &&
          !errorsForInstruction.some((e) => e.field_key === durationKey)
        ) {
          errorsForInstruction.push({
            question_id: questionId,
            // Shown under the duration field (FieldError reads `error`).
            error: t(periodIssue),
            // Shown in the question's error list (it reads `msg` first),
            // away from the field, so it names the medicine.
            msg: t("medication_field_error", {
              medication: displayMedicationName(value),
              error: t(periodIssue),
            }),
            type: "validation_error",
            field_key: durationKey,
            index,
          });
        }

        return errorsForInstruction;
      },
    );

    return [...errors, ...dosageErrors];
  }, []);
}

/** Gives each medicine without one a row key, which edits then carry along. */
function withRowKeys(values: ResponseValue[]): ResponseValue[] {
  return values.map((entry) =>
    entry.type === "medication_request" && Array.isArray(entry.value)
      ? {
          ...entry,
          value: (entry.value as MedicationRequestCreate[]).map((medication) =>
            medication.row_key
              ? medication
              : { ...medication, row_key: newRowKey() },
          ),
        }
      : entry,
  );
}

export function MedicationRequestQuestion({
  questionnaireResponse,
  updateQuestionnaireResponseCB: updateResponse,
  initializeQuestionnaireResponseCB: initializeResponseCB,
  disabled,
  patientId,
  encounterId,
  errors,
  questionnaireId: _questionnaireId,
  questionnaireSlug,
  autoOpenAdd,
}: MedicationRequestQuestionProps) {
  const authUser = useAuthUser();
  const { t } = useTranslation();
  const { facilityId } = useCurrentFacilitySilently();
  const currentUser = useAuthUser() as UserReadMinimal;
  const isPreview = patientId === "preview";
  const [{ prescription: prescriptionId }] = useQueryParams(
    questionnaireFillSearch,
  );
  const medications =
    (questionnaireResponse.values?.[0]?.value as MedicationRequestCreate[]) ||
    [];
  // Every list written from here keeps a row key on each medicine.
  const updateQuestionnaireResponseCB: typeof updateResponse = (
    values,
    questionId,
    note,
  ) => updateResponse(withRowKeys(values), questionId, note);
  const initializeQuestionnaireResponseCB =
    initializeResponseCB &&
    ((values: ResponseValue[]) => initializeResponseCB(withRowKeys(values)));

  const { data: patientMedications } = useQuery({
    queryKey: ["medication_requests", patientId, encounterId, prescriptionId],
    queryFn: query(medicationRequestApi.list, {
      pathParams: { patientId },
      queryParams: {
        encounter: encounterId,
        prescription: prescriptionId,
        ordering: "-modified_date",
        limit: 100,
        facility: facilityId,
      },
    }),
    enabled: !isPreview && !!prescriptionId,
  });

  const { data: prescription } = useQuery({
    queryKey: ["prescription", patientId, prescriptionId],
    queryFn: query(prescriptionApi.get, {
      pathParams: { patientId, id: prescriptionId! },
    }),
    enabled: !isPreview && !!prescriptionId,
  });

  const [expandedMedicationIndex, setExpandedMedicationIndex] = useState<
    number | null
  >(null);

  // A refetch replaces the list in the server's order, by last change: a
  // card open on a saved medicine follows it, not the index it had.
  const [seenResults, setSeenResults] = useState(patientMedications?.results);
  if (patientMedications?.results !== seenResults) {
    setSeenResults(patientMedications?.results);
    const results = patientMedications?.results;
    if (
      results &&
      prescriptionId &&
      initializeQuestionnaireResponseCB &&
      expandedMedicationIndex !== null
    ) {
      const openId = medications[expandedMedicationIndex]?.id;
      const next = openId
        ? results.findIndex((medication) => medication.id === openId)
        : -1;
      setExpandedMedicationIndex(next >= 0 ? next : null);
    }
  }

  // Reconcile fresh server data without reinitializing on clinician edits.
  const initializeResponse = useEffectEvent(() => {
    if (
      prescriptionId &&
      patientMedications?.results &&
      (initializeQuestionnaireResponseCB ||
        questionnaireResponse.values.length === 0)
    ) {
      const results = patientMedications.results;
      (initializeQuestionnaireResponseCB ?? updateQuestionnaireResponseCB)(
        [
          {
            type: "medication_request",
            value: results.map((medication) => ({
              ...medication,
              requested_product_internal: medication.requested_product,
              requested_product: medication.requested_product?.id,
              requester: medication.requester || currentUser,
              dirty: false, // Existing medications are not dirty
              // A saved row keeps its key across refetches, so what points
              // at it (an open options sheet, a step's Undo) still finds it.
              row_key: medications.find((entry) => entry.id === medication.id)
                ?.row_key,
            })),
          },
        ],
        questionnaireResponse.question_id,
      );
    }
  });

  useEffect(() => {
    initializeResponse();
  }, [patientMedications, prescriptionId]);

  // A restored draft comes in without row keys: give each medicine one, so
  // rows, the options sheet and a step's Undo tell duplicates apart. Only
  // keyless medicines change, as a plain update: the initial-value path would
  // merge these values as a server prefill, doubling new medicines and
  // overwriting the draft's baseline.
  const missingRowKey = medications.some((medication) => !medication.row_key);
  const assignRowKeys = useEffectEvent(() =>
    updateQuestionnaireResponseCB(
      questionnaireResponse.values,
      questionnaireResponse.question_id,
    ),
  );
  useEffect(() => {
    if (missingRowKey) assignRowKeys();
  }, [missingRowKey]);

  const [medicationToDelete, setMedicationToDelete] = useState<number | null>(
    null,
  );
  // Same split as Diagnosis: the list and drawers below md, the table above.
  const isMobile = useBreakpoints({ default: true, md: false });
  // Whether the desktop prescription note is shown, once the button or
  // typing has said so (until then it follows the note's text), and whether
  // to put the cursor in it when it opens.
  const [prescriptionNoteOpen, setPrescriptionNoteOpen] = useState<boolean>();
  const [focusPrescriptionNote, setFocusPrescriptionNote] = useState(false);
  const prescriptionNoteId = useId();
  // Load the editor while "Add prescription note" is on offer, so text
  // typed straight after opening the note goes into it, not to the button.
  const offerPrescriptionNote =
    !isMobile && !prescriptionId && medications.length > 0;
  useEffect(() => {
    if (offerPrescriptionNote) preloadRichTextEditor();
  }, [offerPrescriptionNote]);

  // Derive prescription note from new medications (those without an ID)
  const prescriptionNote =
    medications.find((m) => !m.id)?.create_prescription?.note || "";

  // Update prescription note on all new medications
  const updatePrescriptionNote = (note: string) => {
    const updatedMedications = medications.map((medication) =>
      !medication.id && medication.create_prescription
        ? {
            ...medication,
            create_prescription: {
              ...medication.create_prescription,
              note: note || undefined,
            },
          }
        : medication,
    );

    updateQuestionnaireResponseCB(
      [{ type: "medication_request", value: updatedMedications }],
      questionnaireResponse.question_id,
    );
  };

  // Add to template state
  const [medicationToAddToTemplate, setMedicationToAddToTemplate] =
    useState<MedicationRequestCreate | null>(null);
  const [templateSearchQuery, setTemplateSearchQuery] = useState("");
  const [isCreatingNewTemplate, setIsCreatingNewTemplate] = useState(false);
  const [newTemplateName, setNewTemplateName] = useState("");
  const [selectedOrganizations, setSelectedOrganizations] = useState<
    string[] | null
  >(null);

  const queryClient = useQueryClient();

  // Query for templates
  const { data: templatesData, isLoading: isLoadingTemplates } = useQuery({
    queryKey: [
      "questionnaire_response_templates",
      questionnaireSlug,
      templateSearchQuery,
    ],
    queryFn: query.debounced(questionnaireResponseTemplateApi.list, {
      queryParams: {
        questionnaire: filterStructuredQuestionnaireSlugs(questionnaireSlug),
        name: templateSearchQuery || undefined,
        facility: facilityId,
        limit: 20,
      },
    }),
    enabled: !!questionnaireSlug && !!medicationToAddToTemplate,
  });

  // Mutation for adding medication to template
  const addToTemplateMutation = useMutation({
    mutationFn: (params: {
      template: QuestionnaireResponseTemplateReadSpec;
      medication: MedicationRequestCreate;
    }) => {
      // As the form reads them: an older template's ranges become durations.
      const existingMedications = templateMedications(
        params.template.template_data,
      );
      const medicationForTemplate = buildMedicationForTemplate(
        params.medication,
      );

      return mutate(questionnaireResponseTemplateApi.update, {
        pathParams: {
          id: params.template.id!,
        },
      })({
        name: params.template.name,
        description: params.template.description || "",
        template_data: {
          ...params.template.template_data,
          medication_request: [...existingMedications, medicationForTemplate],
          meta: templateMetaForRanges(params.template.template_data?.meta),
        },
        users: [authUser.username],
        facility_organizations: selectedOrganizations || [],
      });
    },
    onSuccess: (_, variables) => {
      toast.success(
        t("medication_added_to_template", {
          template: variables.template.name,
        }),
      );
      queryClient.invalidateQueries({
        queryKey: ["questionnaire_response_templates", questionnaireSlug],
      });
      queryClient.invalidateQueries({
        queryKey: ["questionnaireResponseTemplates", questionnaireSlug],
      });
      setMedicationToAddToTemplate(null);
      setTemplateSearchQuery("");
    },
    onError: () => {
      toast.error(t("failed_to_add_to_template"));
    },
  });

  // Mutation for creating a new template with the medication
  const createTemplateWithMedicationMutation = useMutation({
    mutationFn: (params: {
      name: string;
      medication: MedicationRequestCreate;
    }) => {
      const medicationForTemplate = buildMedicationForTemplate(
        params.medication,
      );

      return mutate(questionnaireResponseTemplateApi.create)({
        name: params.name,
        description: "",
        ...(questionnaireSlug &&
        questionnaireSlug !== "service_request" &&
        questionnaireSlug !== "medication_request"
          ? { questionnaire: questionnaireSlug }
          : {}),
        facility: facilityId,
        template_data: {
          medication_request: [medicationForTemplate],
          service_request: [],
          meta: templateMetaForRanges(),
        },
        users: [authUser.username],
        facility_organizations: selectedOrganizations || [],
      });
    },
    onSuccess: (_, variables) => {
      toast.success(
        t("template_created_with_medication", {
          template: variables.name,
        }),
      );
      queryClient.invalidateQueries({
        queryKey: ["questionnaire_response_templates", questionnaireSlug],
      });
      queryClient.invalidateQueries({
        queryKey: ["questionnaireResponseTemplates", questionnaireSlug],
      });
      setMedicationToAddToTemplate(null);
      setTemplateSearchQuery("");
      setIsCreatingNewTemplate(false);
      setNewTemplateName("");
    },
    onError: () => {
      toast.error(t("failed_to_create_template"));
    },
  });

  const handleAddToTemplate = (medication: MedicationRequestCreate) => {
    setMedicationToAddToTemplate(medication);
    setIsCreatingNewTemplate(false);
    setNewTemplateName("");
  };

  const handleCreateNewTemplateWithMedication = () => {
    if (!medicationToAddToTemplate || !newTemplateName.trim()) return;
    createTemplateWithMedicationMutation.mutate({
      name: newTemplateName.trim(),
      medication: medicationToAddToTemplate,
    });
  };

  const handleSelectTemplate = (
    template: QuestionnaireResponseTemplateReadSpec,
  ) => {
    if (!medicationToAddToTemplate) return;
    addToTemplateMutation.mutate({
      template,
      medication: medicationToAddToTemplate,
    });
  };

  const handleAddMedication = (medication: Code): number => {
    const initialDetails: MedicationRequestCreate = {
      ...parseMedicationStringToRequest(currentUser, medication),
      authored_on: new Date().toISOString(),
      requester: currentUser,
    };
    // A coded medicine names its form ("… oral tablet", "… oral
    // suspension"): start the dose in that unit, the amount left to enter.
    const unit = inferDoseUnit(medication.display);
    if (unit) {
      const [first, ...rest] = initialDetails.dosage_instruction;
      initialDetails.dosage_instruction = [
        {
          ...first,
          dose_and_rate: {
            type: "ordered",
            dose_quantity: { value: "", unit },
          },
        },
        ...rest,
      ];
    }

    return addNewMedication(initialDetails);
  };

  const handleAddProductMedication = (
    productKnowledge: ProductKnowledgeBase,
  ): number => {
    const initialDetails = {
      ...parseMedicationStringToRequest(
        currentUser,
        undefined,
        productKnowledge,
      ),
      authored_on: new Date().toISOString(),
      requester: currentUser,
    };

    if (productKnowledge.product_type === "consumable") {
      // Override the initial (first) instruction for consumables to be PRN
      const [firstInstruction, ...rest] = initialDetails.dosage_instruction;
      initialDetails.dosage_instruction = [
        {
          ...firstInstruction,
          as_needed_boolean: true,
          timing: undefined,
        },
        ...rest,
      ];
    }

    return addNewMedication(initialDetails);
  };

  const addNewMedication = (medication: MedicationRequestCreate) => {
    const newMedications: MedicationRequestCreate[] = [
      ...medications,
      {
        ...medication,
        dispense_status: undefined,
        dirty: true, // Mark new medication as dirty
        create_prescription: {
          status: PrescriptionStatus.active,
          alternate_identifier: "", // Will be set by handler
          note: prescriptionNote || undefined,
        },
      },
    ];

    updateQuestionnaireResponseCB(
      [{ type: "medication_request", value: newMedications }],
      questionnaireResponse.question_id,
    );

    setExpandedMedicationIndex(newMedications.length - 1);
    return newMedications.length - 1;
  };

  // Copies from history or a template arrive here, not through the add
  // picker: open that card on a phone, make the row active on a desktop.
  // The table clears the request once it has taken it, and a phone never
  // makes one, so showing the table again doesn't jump to an old row.
  const [focusRow, setFocusRow] = useState<{ index: number } | null>(null);
  const showCopiedRow = (index: number) => {
    setExpandedMedicationIndex(index);
    if (!isMobile) setFocusRow({ index });
  };

  const handleAddHistoricalMedications = (
    selected: (MedicationRequestRead | MedicationStatementRead)[],
  ) => {
    // Filter and convert MedicationStatement to MedicationRequest if needed
    const medicationRequests = selected.map((record) => {
      if ("dosage_instruction" in record) {
        // Re-prescribing places a new order now. Drop the old order's
        // lifecycle (status, its reason, the date it was placed) so the copy
        // starts active and relative durations run from today.
        const {
          id: _id,
          requested_product,
          status: _status,
          status_reason: _statusReason,
          authored_on: _authoredOn,
          ...request
        } = record as MedicationRequestRead;
        delete request.prescription;
        const dosageInstruction = copySavedDosageSteps(
          request.dosage_instruction,
        );

        return {
          ...request,
          dosage_instruction: dosageInstruction,
          status: "active",
          authored_on: new Date().toISOString(),
          unconfirmed_period_indexes: getPeriodBoundIndexes(dosageInstruction),
          dispense_status: undefined,
          requested_product: requested_product?.id,
          requested_product_internal: requested_product,
          requester: currentUser,
          medication: requested_product?.id ? null : request.medication,
          dirty: true, // Mark as dirty since it's being added as new
          create_prescription: {
            status: PrescriptionStatus.active,
            alternate_identifier: "",
            note: prescriptionNote || undefined,
          },
        } as MedicationRequestCreate;
      } else {
        const statement = record as MedicationStatementRead;
        return {
          ...parseMedicationStringToRequest(currentUser, statement.medication),
          authored_on: new Date().toISOString(),
          note: statement.note,
          dispense_status: undefined,
          requester: currentUser,
          dirty: true, // Mark as dirty since it's being added as new
          create_prescription: {
            status: PrescriptionStatus.active,
            alternate_identifier: "",
            note: prescriptionNote || undefined,
          },
        } as MedicationRequestCreate;
      }
    });
    const newMedications: MedicationRequestCreate[] = [
      ...medications,
      ...medicationRequests,
    ];
    updateQuestionnaireResponseCB(
      [
        {
          type: "medication_request",
          value: newMedications,
        },
      ],
      questionnaireResponse.question_id,
    );
    showCopiedRow(copiedRowToReview(medications.length, medicationRequests));
  };

  const handleRemoveMedication = (index: number) => {
    setMedicationToDelete(index);
  };

  const confirmRemoveMedication = () => {
    if (medicationToDelete === null) return;

    const medication = medications[medicationToDelete];
    if (medication.id) {
      // For existing records, update status to entered_in_error
      const newMedications = medications.map((med, i) =>
        i === medicationToDelete
          ? { ...med, status: "entered_in_error" as const, dirty: true }
          : med,
      );
      updateQuestionnaireResponseCB(
        [{ type: "medication_request", value: newMedications }],
        questionnaireResponse.question_id,
      );
    } else {
      // For new records, remove them completely
      const newMedications = medications.filter(
        (_, i) => i !== medicationToDelete,
      );
      updateQuestionnaireResponseCB(
        [{ type: "medication_request", value: newMedications }],
        questionnaireResponse.question_id,
      );
    }
    setMedicationToDelete(null);
    // On a phone, a card open on the removed medicine moves on to the next
    // one (or the one before), and one open further down follows its row.
    const removedIndex = medicationToDelete;
    const dropped = !medication.id;
    setExpandedMedicationIndex((open) => {
      if (open === null) return null;
      if (open !== removedIndex) {
        return dropped && open > removedIndex ? open - 1 : open;
      }
      const remaining = dropped ? medications.length - 1 : medications.length;
      const next = dropped ? removedIndex : removedIndex + 1;
      if (next < remaining) return next;
      return removedIndex > 0 ? removedIndex - 1 : null;
    });
  };

  const handleUpdateMedication = (
    index: number,
    updates: Partial<MedicationRequestCreate>,
  ) => {
    const newMedications = medications.map((medication, i) =>
      i === index ? { ...medication, ...updates, dirty: true } : medication,
    );

    updateQuestionnaireResponseCB(
      [{ type: "medication_request", value: newMedications }],
      questionnaireResponse.question_id,
    );
  };

  // Only medicines being prescribed now: a saved order keeps its requester.
  const handleApplyRequesterToAll = (user: UserReadMinimal | undefined) => {
    const newMedications = applyRequesterToNewRows(
      medications,
      user || currentUser,
    );

    updateQuestionnaireResponseCB(
      [{ type: "medication_request", value: newMedications }],
      questionnaireResponse.question_id,
    );
    toast.success(t("requester_applied_to_all"));
  };

  // Handler for adding a single medication from a template
  const handleAddSingleMedication = async (med: MedicationRequestCreate) => {
    const medicationToAdd = await fetchProductAndBuildMedication(
      med,
      currentUser,
    );

    const newMedications: MedicationRequestCreate[] = [
      ...medications,
      {
        ...medicationToAdd,
        dispense_status: undefined,
        create_prescription: {
          status: PrescriptionStatus.active,
          alternate_identifier: "",
          note: prescriptionNote || undefined,
        },
      },
    ];

    updateQuestionnaireResponseCB(
      [{ type: "medication_request", value: newMedications }],
      questionnaireResponse.question_id,
    );

    setExpandedMedicationIndex(medications.length);
  };

  const handleApplyTemplate = async (
    template: QuestionnaireResponseTemplateReadSpec,
  ) => {
    const medicationsToAdd = templateMedications(template.template_data);
    if (!medicationsToAdd.length) {
      toast.info(t("template_has_no_medications"));
      throw new Error("Template has no medications");
    }

    try {
      // Fetch product knowledge for each medication using the stored slug
      const medicationsWithProductKnowledge = await Promise.all(
        medicationsToAdd.map((med) =>
          fetchProductAndBuildMedication(med, currentUser),
        ),
      );

      const newMedications: MedicationRequestCreate[] = [
        ...medications,
        ...medicationsWithProductKnowledge.map((med) => ({
          ...med,
          dispense_status: undefined,
          create_prescription: {
            status: PrescriptionStatus.active,
            alternate_identifier: "",
            note: prescriptionNote || undefined,
          },
        })),
      ];

      updateQuestionnaireResponseCB(
        [{ type: "medication_request", value: newMedications }],
        questionnaireResponse.question_id,
      );

      toast.success(
        t("template_applied_medications", {
          count: medicationsToAdd.length,
          name: template.name,
        }),
      );

      showCopiedRow(
        copiedRowToReview(medications.length, medicationsWithProductKnowledge),
      );
    } catch (error) {
      toast.error(t("failed_to_apply_template"));
      throw error;
    }
  };

  const addMedicationPlaceholder = t("add_medication", {
    count: medications.length + 1,
  });

  const history = !prescriptionId ? (
    <HistoricalRecordSelector<MedicationRequestRead | MedicationStatementRead>
      title={t("medication_history")}
      structuredTypes={[
        {
          type: t("past_prescriptions"),
          displayFields: [
            {
              key: "",
              label: t("medicine"),
              render: (med) =>
                "dosage_instruction" in med
                  ? displayMedicationName(med)
                  : med.medication?.display || "",
            },
            {
              key: "dosage_instruction",
              label: t("dosage"),
              render: (instructions) =>
                instructions?.length ? (
                  <DosageInstructionList
                    instructions={instructions}
                    renderItem={(di) => {
                      const freq = formatFrequency(di) || "";
                      return (
                        <div className="flex flex-col">
                          <FormattedDosage instruction={di} fallback="" />
                          {freq && <span>{freq}</span>}
                        </div>
                      );
                    }}
                    gap="sm"
                  />
                ) : (
                  "-"
                ),
            },
            {
              key: "dosage_instruction",
              label: t("duration"),
              render: (instructions) =>
                instructions?.length ? (
                  <DosageInstructionList
                    instructions={instructions}
                    renderItem={(di) => formatDuration(di) || "-"}
                    gap="sm"
                  />
                ) : (
                  "-"
                ),
            },
            {
              key: "requester",
              label: t("prescribed_by"),
              render: (requester) => (
                <div className="flex items-center gap-2">
                  <Avatar
                    imageUrl={requester?.profile_picture_url}
                    name={formatName(requester, true)}
                    className="size-6"
                  />
                  <span className="text-sm truncate">
                    {formatName(requester)}
                  </span>
                </div>
              ),
            },
          ],
          expandableFields: [
            {
              key: "dosage_instruction",
              label: t("instructions"),
              render: (instructions) =>
                instructions
                  ?.flatMap(
                    (di: MedicationRequestDosageInstruction) =>
                      di.additional_instruction?.map((inst) => inst.display) ??
                      [],
                  )
                  .filter(Boolean)
                  .join(", ") || undefined,
            },
            {
              key: "note",
              label: t("notes"),
              render: (note) => note,
            },
          ],
          queryKey: ["medication_requests", patientId],
          queryFn: async (
            limit: number,
            offset: number,
            signal: AbortSignal,
          ) => {
            const response = await query(medicationRequestApi.list, {
              pathParams: { patientId },
              queryParams: {
                limit,
                offset,
                status:
                  "active,on_hold,draft,unknown,ended,completed,cancelled",
              },
            })({ signal });
            return response;
          },
        },
        {
          type: t("medication_statements"),
          displayFields: [
            {
              key: "medication",
              label: t("medicine"),
              render: (med) => med?.display,
            },
            {
              key: "dosage_text",
              label: t("dosage_instruction"),
              render: (dosage) => dosage,
            },
            {
              key: "status",
              label: t("status"),
              render: (status: string) => t(`medication_status__${status}`),
            },
            {
              key: "created_by",
              label: t("prescribed_by"),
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
          ],
          expandableFields: [
            {
              key: "note",
              label: t("notes"),
              render: (note) => note,
            },
          ],
          queryKey: ["medication_statements", patientId],
          queryFn: async (
            limit: number,
            offset: number,
            signal: AbortSignal,
          ) => {
            const response = await query(medicationStatementApi.list, {
              pathParams: { patientId },
              queryParams: {
                limit,
                offset,
                status:
                  "active,on_hold,completed,stopped,unknown,not_taken,intended",
              },
            })({ signal });
            return response;
          },
        },
      ]}
      buttonLabel={t("medication_history")}
      onAddSelected={handleAddHistoricalMedications}
      disableAPI={isPreview}
      disabled={disabled}
      compact={isMobile}
    />
  ) : null;

  const templates =
    !prescriptionId && questionnaireSlug ? (
      <ManageResponseTemplatesSheet
        questionnaireSlug={questionnaireSlug}
        facilityId={facilityId}
        onTemplateSelect={handleApplyTemplate}
        onMedicationSelect={handleAddSingleMedication}
        disabled={disabled || isPreview}
        currentMedications={medications}
        key_filter="medication_request"
        // Mobile: the same size as History beside it; the list already
        // shows how many medicines there are.
        trigger={
          isMobile ? (
            <Button variant="outline" disabled={disabled || isPreview}>
              <BookmarkIcon aria-hidden="true" data-icon="inline-start" />
              {t("templates")}
            </Button>
          ) : undefined
        }
      />
    ) : null;

  // On desktop the editor waits behind "Add prescription note" until it is
  // asked for, or until the note has text (typed, from a template, or
  // saved); the button can hide it again without touching the text. Phones
  // show it directly.
  const hasPrescriptionNote = !!prescriptionNote.trim();
  const showPrescriptionNote =
    isMobile || (prescriptionNoteOpen ?? hasPrescriptionNote);

  // Opened from the button, the note comes into view: the editor takes the
  // cursor without scrolling (Lexical focuses with preventScroll), so it
  // would open below the screen or under the add bar.
  useEffect(() => {
    if (!focusPrescriptionNote || !showPrescriptionNote) return;
    document
      .getElementById(prescriptionNoteId)
      ?.scrollIntoView({ block: "nearest" });
  }, [focusPrescriptionNote, showPrescriptionNote, prescriptionNoteId]);

  const prescriptionNoteField = prescriptionId ? (
    <div className="w-full space-y-2">
      <Label>{t("note")}</Label>
      <div className="p-3 bg-gray-50 border border-gray-200 rounded-md min-h-[80px] text-sm text-gray-700">
        {prescription?.note ? (
          <Markdown
            content={prescription.note}
            richText
            prose={false}
            className="text-sm"
          />
        ) : (
          <span className="text-gray-400 italic">{t("no_notes")}</span>
        )}
      </div>
    </div>
  ) : medications.length > 0 && showPrescriptionNote ? (
    // The bottom margin keeps it clear of the sticky add bar when scrolled to.
    <div id={prescriptionNoteId} className="w-full scroll-mb-24 space-y-2">
      <Label>{isMobile ? t("note") : t("prescription_note")}</Label>
      <RichTextEditor
        label={isMobile ? t("note") : t("prescription_note")}
        placeholder={t("prescription_note_placeholder")}
        value={prescriptionNote}
        onChange={(note) => {
          // Once written in, the note stays open even if emptied again.
          setPrescriptionNoteOpen(true);
          updatePrescriptionNote(note);
        }}
        disabled={disabled}
        autoFocus={focusPrescriptionNote}
      />
    </div>
  ) : null;

  // Left of the desktop requester row: adds, shows or hides the note.
  // Hiding keeps the text; it is still saved.
  const hiddenPrescriptionNote = !showPrescriptionNote && hasPrescriptionNote;
  const prescriptionNoteToggle =
    prescriptionId || isMobile ? undefined : (
      <Button
        type="button"
        variant="tertiary"
        size="sm"
        aria-expanded={showPrescriptionNote}
        aria-controls={showPrescriptionNote ? prescriptionNoteId : undefined}
        aria-describedby={
          hiddenPrescriptionNote ? `${prescriptionNoteId}-added` : undefined
        }
        // Showing or hiding changes nothing, so only adding needs an
        // editable form.
        disabled={disabled && !hasPrescriptionNote}
        onClick={() => {
          setFocusPrescriptionNote(!showPrescriptionNote);
          setPrescriptionNoteOpen(!showPrescriptionNote);
        }}
      >
        <NotebookPen aria-hidden="true" data-icon="inline-start" />
        {showPrescriptionNote
          ? t("hide_prescription_note")
          : hasPrescriptionNote
            ? t("show_prescription_note")
            : t("add_prescription_note")}
        {/* A hidden note with text gets a trailing dot. */}
        {hiddenPrescriptionNote && (
          <>
            <Indicator variant="filled" tone="primary" size="sm" />
            <span id={`${prescriptionNoteId}-added`} className="sr-only">
              {t("note_added")}
            </span>
          </>
        )}
      </Button>
    );

  return (
    <div className="min-w-0 w-full space-y-4">
      <ConfirmActionDialog
        open={medicationToDelete !== null}
        onOpenChange={(open) => !open && setMedicationToDelete(null)}
        onConfirm={confirmRemoveMedication}
        title={t("remove_medication")}
        description={t("remove_medication_confirmation", {
          medication: displayMedicationName(medications[medicationToDelete!]),
        })}
        confirmText={t("remove")}
        variant="destructive"
      />
      {/* Desktop puts history and templates in the question's title row;
          mobile shows them as two equal buttons under the add field, as
          the CareUI template does. */}
      {!isMobile && (history || templates) && (
        <QuestionHeaderAction>
          {history}
          {templates}
        </QuestionHeaderAction>
      )}
      {/* Add to Template Dialog */}
      <AddToTemplateDialog
        open={!!medicationToAddToTemplate}
        onOpenChange={(open) => {
          if (!open) {
            setMedicationToAddToTemplate(null);
            setTemplateSearchQuery("");
            setIsCreatingNewTemplate(false);
            setNewTemplateName("");
            setSelectedOrganizations(null);
          }
        }}
        item={medicationToAddToTemplate}
        itemDisplayName={(med) => displayMedicationName(med)}
        itemType="medication"
        isCreatingNewTemplate={isCreatingNewTemplate}
        setIsCreatingNewTemplate={setIsCreatingNewTemplate}
        newTemplateName={newTemplateName}
        setNewTemplateName={setNewTemplateName}
        templateSearchQuery={templateSearchQuery}
        setTemplateSearchQuery={setTemplateSearchQuery}
        templatesData={templatesData}
        isLoadingTemplates={isLoadingTemplates}
        onCreateNewTemplate={handleCreateNewTemplateWithMedication}
        onSelectTemplate={handleSelectTemplate}
        isCreating={createTemplateWithMedicationMutation.isPending}
        isAdding={addToTemplateMutation.isPending}
        facilityId={facilityId}
        selectedOrganizations={selectedOrganizations}
        onSelectedOrganizationsChange={setSelectedOrganizations}
      />
      {!!patientMedications?.count && patientMedications.count > 100 && (
        <Alert className="bg-yellow-50 border-yellow-200">
          <AlertTriangle className="h-4 w-4 text-yellow-600" />
          <AlertDescription className="text-yellow-800">
            {t("medication_list_truncated_warning", {
              shown: 100,
              total: patientMedications.count,
            })}
          </AlertDescription>
        </Alert>
      )}
      {isMobile ? (
        <MedicationRequestMobile
          medications={medications}
          questionId={questionnaireResponse.question_id}
          errors={errors}
          disabled={disabled}
          facilityId={facilityId}
          canAdd={!prescriptionId}
          addPlaceholder={addMedicationPlaceholder}
          startActions={
            (history || templates) && (
              <>
                {history}
                {templates}
              </>
            )
          }
          note={prescriptionNoteField}
          openIndex={expandedMedicationIndex}
          onOpenIndexChange={setExpandedMedicationIndex}
          onAddProduct={handleAddProductMedication}
          onAddCode={handleAddMedication}
          onUpdate={handleUpdateMedication}
          onRemove={handleRemoveMedication}
          onAddToTemplate={questionnaireSlug ? handleAddToTemplate : undefined}
          onCopyRequesterToAll={handleApplyRequesterToAll}
        />
      ) : (
        <MedicationRequestDesktop
          medications={medications}
          questionId={questionnaireResponse.question_id}
          errors={errors}
          disabled={disabled}
          facilityId={facilityId}
          canAdd={!prescriptionId}
          autoOpenAdd={autoOpenAdd && !isPreview}
          addPlaceholder={addMedicationPlaceholder}
          note={prescriptionNoteField}
          noteToggle={prescriptionNoteToggle}
          focusRow={focusRow}
          onFocusRowDone={() => setFocusRow(null)}
          onAddProduct={handleAddProductMedication}
          onAddCode={handleAddMedication}
          onUpdate={handleUpdateMedication}
          onRemove={handleRemoveMedication}
          onAddToTemplate={questionnaireSlug ? handleAddToTemplate : undefined}
          onCopyRequesterToAll={handleApplyRequesterToAll}
        />
      )}
    </div>
  );
}
