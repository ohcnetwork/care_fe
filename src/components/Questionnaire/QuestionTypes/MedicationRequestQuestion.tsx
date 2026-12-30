import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { t } from "i18next";
import {
  AlertTriangle,
  ChevronsDownUp,
  ChevronsUpDown,
  CopyPlus,
  CircleMinus as MinusCircledIcon,
  MoreVerticalIcon,
  Pipette,
  PlusIcon,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import React, {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { useQueryParams } from "@/lib/router/queryParams";
import { questionnaireFillSearch } from "@/lib/router/search/questionnaire";
import { cn } from "@/lib/utils";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { CombinedDatePicker } from "@/components/ui/combined-date-picker";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Markdown } from "@/components/ui/markdown";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import { ComboboxQuantityInput } from "@/components/Common/ComboboxQuantityInput";
import ConfirmActionDialog from "@/components/Common/ConfirmActionDialog";
import { RichTextEditor } from "@/components/Common/RichTextEditor";
import UserSelector from "@/components/Common/UserSelector";
import { HistoricalRecordSelector } from "@/components/HistoricalRecordSelector";
import { DosageFrequencyInput } from "@/components/Medicine/DosageFrequencyInput";
import { DosageInstructionList } from "@/components/Medicine/DosageInstructionList";
import { DurationInput } from "@/components/Medicine/DurationInput";
import InstructionsPopover from "@/components/Medicine/InstructionsPopover";
import {
  formatDoseForInput,
  formatDuration,
  formatFrequency,
} from "@/components/Medicine/utils";
import { AddToTemplateDialog } from "@/components/Questionnaire/AddToTemplateDialog";
import { EntitySelectionDrawer } from "@/components/Questionnaire/EntitySelectionDrawer";
import MedicationValueSetSelect from "@/components/Questionnaire/MedicationValueSetSelect";
import { FieldError } from "@/components/Questionnaire/QuestionTypes/FieldError";
import ValueSetSelect from "@/components/Questionnaire/ValueSetSelect";
import { usePendingAnswer } from "@/components/QuestionnaireV2/form/pendingAnswers";

import useAuthUser from "@/hooks/useAuthUser";
import useBreakpoints from "@/hooks/useBreakpoints";

import { Avatar } from "@/components/Common/Avatar";
import { FormattedDosage } from "@/components/Medicine/FormattedDosage";
import { useCurrentFacilitySilently } from "@/pages/Facility/utils/useCurrentFacility";
import { Code } from "@/types/base/code/code";
import {
  buildTimingForTextDosage,
  displayMedicationName,
  DoseRange,
  getTimingBounds,
  hasPeriodEnded,
  INACTIVE_MEDICATION_STATUSES,
  MEDICATION_REQUEST_INTENT,
  MedicationRequestCreate,
  MedicationRequestDosageInstruction,
  MedicationRequestIntent,
  MedicationRequestRead,
  MedicationRequestTemplateSpec,
  parseMedicationStringToRequest,
  sumManSlots,
  TimingBounds,
  timingBoundsToRepeat,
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
import {
  useFieldError,
  validateFields,
} from "@/types/questionnaire/validation";
import { UserReadMinimal } from "@/types/user/user";
import { isPositive } from "@/Utils/decimal";
import mutate from "@/Utils/request/mutate";
import query, { callApi } from "@/Utils/request/query";
import { formatName } from "@/Utils/utils";

import { filterStructuredQuestionnaireSlugs } from "@/components/Questionnaire/data/StructuredFormData";
import ManageResponseTemplatesSheet from "@/components/Questionnaire/ManageResponseTemplatesSheet";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Question } from "@/types/questionnaire/question";

/**
 * Builds a medication object suitable for storing in a template.
 * Converts internal representations to template-friendly format.
 */
export function buildMedicationForTemplate(
  medication: MedicationRequestCreate,
): Record<string, unknown> {
  const medicationForTemplate: Record<string, unknown> = {
    ...medication,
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
  signal: AbortSignal,
): Promise<MedicationRequestCreate> {
  // Templates store a product slug. The request needs the corresponding UUID.
  const slug = med.requested_product;
  if (slug && med.medication) {
    throw new Error("Template medication contains conflicting identifiers");
  }
  const productKnowledge = slug
    ? await callApi(productKnowledgeApi.retrieveProductKnowledge, {
        pathParams: { slug },
        signal,
      })
    : undefined;

  if (slug ? !productKnowledge?.id : !med.medication?.code) {
    throw new Error("Template medication is missing its identifier");
  }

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
    requested_product: productKnowledge?.id,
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
}

const MEDICATION_REQUEST_FIELDS = {
  DOSAGE: {
    key: "dosage_instruction.dose",
    required: true,
    validate: (value: unknown) => {
      const dosageInstruction =
        value as MedicationRequestCreate["dosage_instruction"][0];
      const doseAndRate = dosageInstruction?.dose_and_rate;
      const doseQuantityValue = doseAndRate?.dose_quantity?.value;
      const doseRange = doseAndRate?.dose_range;

      if (doseQuantityValue != null) {
        return isPositive(doseQuantityValue);
      }

      if (doseRange) {
        const low = doseRange.low?.value;
        const high = doseRange.high?.value;
        return isPositive(low ?? "0") && isPositive(high ?? "0");
      }

      return false;
    },
  },
  FREQUENCY: {
    key: "dosage_instruction.frequency",
    required: true,
    validate: (value: unknown) => {
      const dosageInstruction =
        value as MedicationRequestCreate["dosage_instruction"][0];
      // A real frequency carries an explicit FHIR timing code, an as-needed
      // flag, or a free-text M-A-N pattern. A bare `timing` is not enough:
      // setting a duration alone auto-creates a `frequency:1` repeat with no
      // code/text, which must not satisfy the frequency requirement.
      return !!(
        dosageInstruction?.as_needed_boolean ||
        dosageInstruction?.text ||
        dosageInstruction?.timing?.code
      );
    },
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

/**
 * The i18n key of what the prescriber still has to do about fixed dates copied
 * from a past order or a template, or null. Copied dates that have already
 * ended must be replaced; others only confirmed. Once the bound is gone (e.g.
 * the frequency was changed to SOS), there is nothing left to do.
 */
function getCopiedPeriodIssue(
  medication: MedicationRequestCreate,
  dosageIdx: number,
): "copied_dates_ended" | "confirm_copied_dates" | null {
  if (!medication.unconfirmed_period_indexes?.includes(dosageIdx)) return null;
  const bounds = getTimingBounds(
    medication.dosage_instruction[dosageIdx]?.timing?.repeat,
  );
  if (bounds?.type !== "period") return null;
  return hasPeriodEnded(bounds.value)
    ? "copied_dates_ended"
    : "confirm_copied_dates";
}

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

        const errorsForInstruction = fieldErrors.map((error) =>
          // Duration carries a specific "why it's invalid" message; the
          // required dose/frequency fields read as a plain required error.
          error.field_key?.endsWith(".duration")
            ? error
            : { ...error, error: t("field_required") },
        );

        const durationKey = `${keyPrefix}.duration`;
        const periodIssue = getCopiedPeriodIssue(value, dosageIdx);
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

export function MedicationRequestQuestion({
  questionnaireResponse,
  updateQuestionnaireResponseCB,
  initializeQuestionnaireResponseCB,
  disabled,
  patientId,
  encounterId,
  errors,
  questionnaireId,
  questionnaireSlug,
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

  // Reconcile fresh server data without reinitializing on clinician edits.
  const initializeResponse = useEffectEvent(() => {
    if (
      prescriptionId &&
      patientMedications?.results &&
      (initializeQuestionnaireResponseCB ||
        questionnaireResponse.values.length === 0)
    ) {
      (initializeQuestionnaireResponseCB ?? updateQuestionnaireResponseCB)(
        [
          {
            type: "medication_request",
            value: patientMedications.results.map((medication) => ({
              ...medication,
              requested_product_internal: medication.requested_product,
              requested_product: medication.requested_product?.id,
              requester: medication.requester || currentUser,
              dirty: false, // Existing medications are not dirty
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

  const [expandedMedicationIndex, setExpandedMedicationIndex] = useState<
    number | null
  >(null);

  const [medicationToDelete, setMedicationToDelete] = useState<number | null>(
    null,
  );
  const [showAdvancedFields, setShowAdvancedFields] = useState(false);
  const desktopLayout = useBreakpoints({ lg: true, default: false });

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

  const [newMedicationInSheet, setNewMedicationInSheet] =
    useState<MedicationRequestCreate | null>(null);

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
      const existingMedications =
        params.template.template_data?.medication_request || [];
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

  const handleAddMedication = (medication: Code) => {
    const initialDetails: MedicationRequestCreate = {
      ...parseMedicationStringToRequest(currentUser, medication),
      authored_on: new Date().toISOString(),
      requester: currentUser,
    };

    if (desktopLayout) {
      addNewMedication(initialDetails);
    } else {
      setNewMedicationInSheet(initialDetails);
    }
  };

  const handleAddProductMedication = (
    productKnowledge: ProductKnowledgeBase,
  ) => {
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

    if (desktopLayout) {
      addNewMedication(initialDetails);
    } else {
      setNewMedicationInSheet(initialDetails);
    }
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
    setNewMedicationInSheet(null);
  };

  const handleConfirmMedicationInSheet = () => {
    if (!newMedicationInSheet) return;
    addNewMedication(newMedicationInSheet);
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

        return {
          ...request,
          status: "active",
          authored_on: new Date().toISOString(),
          unconfirmed_period_indexes: getPeriodBoundIndexes(
            request.dosage_instruction,
          ),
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
    // Open the first copy whose dates need the prescriber: on a phone,
    // only the expanded card shows its fields.
    setExpandedMedicationIndex(
      medications.length +
        Math.max(findFirstCopiedPeriodIssue(medicationRequests), 0),
    );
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

  const handleApplyRequesterToAll = (user: UserReadMinimal | undefined) => {
    const newMedications = medications.map((medication) => ({
      ...medication,
      requester: user || currentUser,
      dirty: true,
    }));

    updateQuestionnaireResponseCB(
      [{ type: "medication_request", value: newMedications }],
      questionnaireResponse.question_id,
    );
    toast.success(t("requester_applied_to_all"));
  };

  // Keep Save waiting even when the template sheet closes. Removing this
  // question or switching prescriptions invalidates all its pending additions.
  const [pendingTemplates, setPendingTemplates] = useState(0);
  usePendingAnswer(pendingTemplates > 0);
  const templateLookups = useRef<AbortController | null>(null);
  useLayoutEffect(() => {
    const controller = new AbortController();
    templateLookups.current = controller;
    return () => controller.abort();
  }, [
    patientId,
    encounterId,
    prescriptionId,
    questionnaireId,
    questionnaireResponse.question_id,
  ]);

  // The writer replaces the list and its path can move when an earlier
  // repeat row is removed. Resolve both against the latest committed render.
  const prescriptionState = {
    medications,
    prescriptionNote,
    write: updateQuestionnaireResponseCB,
  };
  const latestPrescription = useRef(prescriptionState);
  useLayoutEffect(() => {
    latestPrescription.current = prescriptionState;
  });

  const appendTemplateMedications = (additions: MedicationRequestCreate[]) => {
    const {
      medications: current,
      prescriptionNote: note,
      write,
    } = latestPrescription.current;
    const next: MedicationRequestCreate[] = [
      ...current,
      ...additions.map((med) => ({
        ...med,
        create_prescription: {
          status: PrescriptionStatus.active,
          alternate_identifier: "",
          note: note || undefined,
        },
      })),
    ];

    write(
      [{ type: "medication_request", value: next }],
      questionnaireResponse.question_id,
    );
    // Another selection can finish before the response re-renders.
    latestPrescription.current.medications = next;

    // On mobile, expand the first copy whose dates need confirmation.
    setExpandedMedicationIndex(
      current.length + Math.max(findFirstCopiedPeriodIssue(additions), 0),
    );
  };

  const addTemplateMedications = async (
    entries: MedicationRequestTemplateSpec[],
    template?: QuestionnaireResponseTemplateReadSpec,
  ) => {
    const scope = templateLookups.current!.signal;
    const lookup = new AbortController();
    const cancel = () => lookup.abort();
    scope.addEventListener("abort", cancel);
    // A stalled lookup must not hold Save indefinitely.
    const timer = setTimeout(cancel, 10_000);
    setPendingTemplates((count) => count + 1);
    try {
      // Resolve the entire selection before changing the prescription.
      const additions = await Promise.all(
        entries.map((med) =>
          fetchProductAndBuildMedication(med, currentUser, lookup.signal),
        ),
      );
      if (lookup.signal.aborted) throw new Error("Template lookup cancelled");
      appendTemplateMedications(additions);
      toast.success(
        template
          ? t("template_applied_medications", {
              count: entries.length,
              name: template.name,
            })
          : t("medication_added"),
      );
    } catch (error) {
      if (!scope.aborted) toast.error(t("failed_to_apply_template"));
      // Only Apply awaits a result before marking the template applied.
      if (template) throw error;
    } finally {
      clearTimeout(timer);
      scope.removeEventListener("abort", cancel);
      lookup.abort();
      setPendingTemplates((count) => count - 1);
    }
  };

  const handleApplyTemplate = async (
    template: QuestionnaireResponseTemplateReadSpec,
  ) => {
    const templateMedications = template.template_data?.medication_request;
    if (!templateMedications?.length) {
      toast.info(t("template_has_no_medications"));
      throw new Error("Template has no medications");
    }

    await addTemplateMedications(templateMedications, template);
  };

  const newMedicationSheetContent = (
    <div className="space-y-3">
      {newMedicationInSheet && (
        <MedicationRequestGridRow
          medication={newMedicationInSheet}
          disabled={disabled}
          onUpdate={(updates) => {
            if (newMedicationInSheet) {
              setNewMedicationInSheet({
                ...newMedicationInSheet,
                ...updates,
              });
            }
          }}
          onRemove={() => {}}
          index={-1}
          questionId={questionnaireResponse.question_id}
          errors={errors}
          facilityId={facilityId}
          showAdvancedFields={true}
        />
      )}
    </div>
  );

  const addMedicationPlaceholder = t("add_medication", {
    count: medications.length + 1,
  });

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
      <div className="flex flex-wrap items-center justify-end">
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

        {!prescriptionId && (
          <div className="flex flex-wrap items-center gap-2">
            <HistoricalRecordSelector<
              MedicationRequestRead | MedicationStatementRead
            >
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
                                  <FormattedDosage
                                    instruction={di}
                                    fallback=""
                                  />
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
                              di.additional_instruction?.map(
                                (inst) => inst.display,
                              ) ?? [],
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
                      render: (status: string) =>
                        t(`medication_status__${status}`),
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
            />
            {questionnaireSlug && (
              <ManageResponseTemplatesSheet
                questionnaireSlug={questionnaireSlug}
                facilityId={facilityId}
                onTemplateSelect={handleApplyTemplate}
                onMedicationSelect={(med) => addTemplateMedications([med])}
                disabled={disabled || isPreview}
                currentMedications={medications}
                key_filter="medication_request"
              />
            )}
          </div>
        )}
      </div>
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
      {medications.length > 0 && (
        <div className="md:overflow-x-auto w-auto">
          <div className="min-w-fit">
            <div
              className={cn(
                "relative lg:border border-gray-200 rounded-md",
                // Must equal the sum of the grid-column tracks below so the
                // table can expand to its full content width. Keep in sync when
                // a column width changes (e.g. the duration column at index 3).
                showAdvancedFields ? "max-w-[2718px]" : "max-w-[1148px]",
                {
                  "bg-gray-50/50": !desktopLayout,
                },
              )}
            >
              {/* Header - Only show on desktop */}
              <div
                className={cn(
                  "hidden lg:grid bg-gray-50 border-b border-gray-200 text-sm font-medium text-gray-500",
                  showAdvancedFields
                    ? "grid-cols-[280px_220px_180px_200px_40px_300px_180px_250px_180px_160px_220px_280px_180px_48px]"
                    : "grid-cols-[280px_220px_180px_200px_40px_180px_48px]",
                )}
              >
                <div className="font-semibold text-gray-600 p-3 border-r border-gray-200">
                  {t("medicine")}
                </div>
                <div className="font-semibold text-gray-600 p-3 border-r border-gray-200">
                  {t("dosage")}
                  <span className="text-red-500 ml-0.5">*</span>
                </div>
                <div className="font-semibold text-gray-600 p-3 border-r border-gray-200">
                  {t("frequency")}
                  <span className="text-red-500 ml-0.5">*</span>
                </div>
                <div className="font-semibold text-gray-600 p-3 border-r border-gray-200">
                  {t("duration")}
                </div>
                {/* Expand/Collapse bar for advanced fields */}
                <Button
                  type="button"
                  variant="ghost"
                  className={cn(
                    "h-full rounded-none px-0",
                    cn(
                      "flex items-center justify-center border-r border-gray-200 cursor-pointer transition-colors",
                      showAdvancedFields
                        ? "bg-primary-50 hover:bg-primary-100"
                        : "bg-gray-100 hover:bg-gray-200",
                    ),
                  )}
                  onClick={() => setShowAdvancedFields(!showAdvancedFields)}
                  title={
                    showAdvancedFields
                      ? t("hide_advanced_fields")
                      : t("show_advanced_fields")
                  }
                >
                  {showAdvancedFields ? (
                    <ChevronsDownUp className="h-4 w-4 text-primary-600 rotate-90" />
                  ) : (
                    <ChevronsUpDown className="h-4 w-4 text-gray-500 rotate-90" />
                  )}
                </Button>
                {/* Advanced fields - inserted between bar and notes when expanded */}
                {showAdvancedFields && (
                  <>
                    <div className="font-semibold text-gray-600 p-3 border-r border-gray-200">
                      {t("instructions")}
                    </div>
                    <div className="font-semibold text-gray-600 p-3 border-r border-gray-200">
                      {t("route")}
                    </div>
                    <div className="font-semibold text-gray-600 p-3 border-r border-gray-200">
                      {t("site")}
                    </div>
                    <div className="font-semibold text-gray-600 p-3 border-r border-gray-200">
                      {t("method")}
                    </div>
                    <div className="font-semibold text-gray-600 p-3 border-r border-gray-200">
                      {t("intent")}
                    </div>
                    <div className="font-semibold text-gray-600 p-3 border-r border-gray-200">
                      {t("authored_on")}
                    </div>
                    <div className="font-semibold text-gray-600 p-3 border-r border-gray-200">
                      {t("requester")}
                    </div>
                  </>
                )}
                {/* Notes - Always visible, at the end before remove button */}
                <div className="font-semibold text-gray-600 p-3 border-r border-gray-200">
                  {t("note")}
                </div>
                <div className="font-semibold text-gray-600 p-3 sticky right-0 bg-gray-50 shadow-[-12px_0_15px_-4px_rgba(0,0,0,0.15)] w-12" />
              </div>

              {/* Body */}
              <div
                className={cn("bg-white", {
                  "bg-transparent": !desktopLayout,
                })}
              >
                {medications.map((medication, index) => {
                  const isInactive = INACTIVE_MEDICATION_STATUSES.includes(
                    medication.status as (typeof INACTIVE_MEDICATION_STATUSES)[number],
                  );
                  return (
                    <React.Fragment key={medication.id || index}>
                      {!desktopLayout ? (
                        <Card
                          className={cn(
                            "mb-2 rounded-lg border-0 shadow-none",
                            expandedMedicationIndex === index &&
                              "border border-primary-500",
                          )}
                        >
                          <Collapsible
                            open={expandedMedicationIndex === index}
                            onOpenChange={() => {
                              setExpandedMedicationIndex(
                                expandedMedicationIndex === index
                                  ? null
                                  : index,
                              );
                            }}
                            className="w-full"
                          >
                            <CollapsibleTrigger asChild>
                              <CardHeader
                                className={cn(
                                  "p-2 rounded-lg shadow-none bg-gray-50 cursor-pointer active:bg-gray-100 transition-colors",
                                  {
                                    "bg-gray-200 border border-gray-300":
                                      expandedMedicationIndex !== index,
                                  },
                                )}
                              >
                                <div className="flex flex-col space-y-1">
                                  <div className="flex items-center justify-between">
                                    <div className="flex-1 min-w-0 mr-2">
                                      <CardTitle
                                        className={cn(
                                          "text-base text-gray-950 break-all",
                                          isInactive &&
                                            medication.status !== "ended" &&
                                            "line-through",
                                        )}
                                        title={
                                          medication.medication?.display ||
                                          medication.requested_product_internal
                                            ?.name
                                        }
                                      >
                                        {medication.medication?.display ||
                                          medication.requested_product_internal
                                            ?.name}
                                      </CardTitle>
                                    </div>
                                    <div className="flex items-center gap-2 shrink-0">
                                      {expandedMedicationIndex === index ? (
                                        <Button
                                          variant="ghost"
                                          size="icon"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            handleRemoveMedication(index);
                                          }}
                                          disabled={isInactive || disabled}
                                          className="size-10 p-4 border border-gray-400 bg-white shadow text-destructive"
                                          aria-label="Remove medication"
                                        >
                                          <MinusCircledIcon className="size-5" />
                                        </Button>
                                      ) : null}
                                      <Button
                                        variant="ghost"
                                        size="icon"
                                        className="size-10 border border-gray-400 bg-white shadow p-4 pointer-events-none"
                                        aria-label={
                                          expandedMedicationIndex === index
                                            ? "Collapse medication"
                                            : "Expand medication"
                                        }
                                      >
                                        {expandedMedicationIndex === index ? (
                                          <ChevronsDownUp className="size-5" />
                                        ) : (
                                          <ChevronsUpDown className="size-5" />
                                        )}
                                      </Button>
                                    </div>
                                  </div>
                                  {expandedMedicationIndex !== index && (
                                    <div className="text-sm mt-1 text-gray-600 space-y-0.5">
                                      {medication.dosage_instruction.map(
                                        (di, dIdx) => {
                                          const freq = formatFrequency(di);
                                          const periodIssue =
                                            getCopiedPeriodIssue(
                                              medication,
                                              dIdx,
                                            );
                                          return (
                                            <div key={dIdx}>
                                              {formatDoseForInput(
                                                di.dose_and_rate,
                                              )}

                                              {freq && ` · ${freq}`}

                                              {formatDuration(di) &&
                                                ` · ${formatDuration(di)}`}
                                              {periodIssue && (
                                                <div className="text-amber-700">
                                                  {t(periodIssue)}
                                                </div>
                                              )}
                                            </div>
                                          );
                                        },
                                      )}
                                    </div>
                                  )}
                                </div>
                              </CardHeader>
                            </CollapsibleTrigger>
                            <CollapsibleContent>
                              <CardContent className="p-2 pt-2 space-y-3 rounded-lg bg-gray-50">
                                <MedicationRequestGridRow
                                  medication={medication}
                                  disabled={disabled}
                                  onUpdate={(updates) =>
                                    handleUpdateMedication(index, updates)
                                  }
                                  onRemove={() => handleRemoveMedication(index)}
                                  onAddToTemplate={
                                    questionnaireSlug
                                      ? handleAddToTemplate
                                      : undefined
                                  }
                                  onCopyRequesterToAll={
                                    handleApplyRequesterToAll
                                  }
                                  index={index}
                                  questionId={questionnaireResponse.question_id}
                                  errors={errors}
                                  facilityId={facilityId}
                                  showAdvancedFields={true}
                                  showCopyRequester={medications.length > 1}
                                />
                              </CardContent>
                            </CollapsibleContent>
                          </Collapsible>
                        </Card>
                      ) : (
                        <MedicationRequestGridRow
                          medication={medication}
                          disabled={disabled || isInactive}
                          onUpdate={(updates) =>
                            handleUpdateMedication(index, updates)
                          }
                          onRemove={() => handleRemoveMedication(index)}
                          onAddToTemplate={
                            questionnaireSlug ? handleAddToTemplate : undefined
                          }
                          onCopyRequesterToAll={handleApplyRequesterToAll}
                          index={index}
                          questionId={questionnaireResponse.question_id}
                          errors={errors}
                          facilityId={facilityId}
                          showAdvancedFields={showAdvancedFields}
                          onToggleAdvanced={() =>
                            setShowAdvancedFields(!showAdvancedFields)
                          }
                          showCopyRequester={medications.length > 1}
                        />
                      )}
                    </React.Fragment>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {!prescriptionId &&
        (!desktopLayout ? (
          <>
            <EntitySelectionDrawer
              open={!!newMedicationInSheet}
              onOpenChange={(isOpen) => {
                if (!isOpen) {
                  setNewMedicationInSheet(null);
                }
              }}
              system="system-medication"
              entityType="medication"
              searchPostFix=" clinical drug"
              disabled={disabled}
              onEntitySelected={handleAddMedication}
              onConfirm={handleConfirmMedicationInSheet}
              placeholder={addMedicationPlaceholder}
              onProductEntitySelected={handleAddProductMedication}
              enableProduct
            >
              {newMedicationSheetContent}
            </EntitySelectionDrawer>
          </>
        ) : (
          <div className="flex min-w-0 w-full gap-1">
            <MedicationValueSetSelect
              placeholder={addMedicationPlaceholder}
              onSelect={handleAddMedication}
              onProductSelect={handleAddProductMedication}
              disabled={disabled}
              title={t("select_medication")}
            />
          </div>
        ))}

      {/* Prescription Note Field - show when editing, or when creating with at least one medication */}
      {(prescriptionId || medications.length > 0) && (
        <div className="w-full space-y-2">
          <Label>{t("note")}</Label>
          {prescriptionId ? (
            <div className="p-3 bg-gray-50 border border-gray-200 rounded-md min-h-[80px] text-sm text-gray-700">
              {prescription?.note ? (
                <Markdown
                  content={prescription.note}
                  prose={false}
                  className="text-sm"
                />
              ) : (
                <span className="text-gray-400 italic">{t("no_notes")}</span>
              )}
            </div>
          ) : (
            <RichTextEditor
              label={t("note")}
              placeholder={t("prescription_note_placeholder")}
              value={prescriptionNote}
              onChange={updatePrescriptionNote}
              disabled={disabled}
            />
          )}
        </div>
      )}
    </div>
  );
}

interface MedicationRequestGridRowProps {
  medication: MedicationRequestCreate;
  disabled?: boolean;
  onUpdate?: (medication: Partial<MedicationRequestCreate>) => void;
  onRemove?: () => void;
  onAddToTemplate?: (medication: MedicationRequestCreate) => void;
  onCopyRequesterToAll?: (requester: UserReadMinimal) => void;
  index: number;
  questionId: string;
  errors?: QuestionValidationError[];
  facilityId?: string;
  showAdvancedFields?: boolean;
  onToggleAdvanced?: () => void;
  showCopyRequester?: boolean;
}

const MedicationRequestGridRow: React.FC<MedicationRequestGridRowProps> = ({
  medication,
  disabled,
  onUpdate,
  onRemove,
  onAddToTemplate,
  onCopyRequesterToAll,
  index,
  questionId,
  errors,
  facilityId,
  showAdvancedFields = false,
  onToggleAdvanced,
  showCopyRequester = false,
}) => {
  const { t } = useTranslation();
  const [showDosageDialog, setShowDosageDialog] = useState<number | null>(null);
  const [showMobileAdvanced, setShowMobileAdvanced] = useState(false);
  const desktopLayout = useBreakpoints({ lg: true, default: false });
  const isReadOnly = !!medication.id;
  const { hasError } = useFieldError(questionId, errors, index);

  const handleUpdateDosageInstruction = (
    dosageIndex: number,
    updates: Partial<MedicationRequestDosageInstruction>,
    medicationUpdates?: Partial<MedicationRequestCreate>,
  ) => {
    const updatedInstructions = medication.dosage_instruction.map(
      (instruction, i) =>
        i === dosageIndex ? { ...instruction, ...updates } : instruction,
    );
    onUpdate?.({
      dosage_instruction: updatedInstructions,
      ...medicationUpdates,
    });
  };

  const handleAddDosageInstruction = () => {
    onUpdate?.({
      dosage_instruction: [
        ...medication.dosage_instruction,
        { as_needed_boolean: false },
      ],
    });
  };

  const handleRemoveDosageInstruction = (dosageIndex: number) => {
    if (medication.dosage_instruction.length <= 1) return;
    onUpdate?.({
      dosage_instruction: medication.dosage_instruction.filter(
        (_, i) => i !== dosageIndex,
      ),
      // Keep the copied-dates markers pointing at the same instructions.
      unconfirmed_period_indexes: medication.unconfirmed_period_indexes
        ?.filter((i) => i !== dosageIndex)
        .map((i) => (i > dosageIndex ? i - 1 : i)),
    });
  };

  const getInstructions = (dosageIdx: number): Code[] =>
    medication.dosage_instruction[dosageIdx]?.additional_instruction || [];

  const addInstruction = (dosageIdx: number, instruction: Code) => {
    const current = getInstructions(dosageIdx);
    if (!current.some((item) => item.code === instruction.code)) {
      handleUpdateDosageInstruction(dosageIdx, {
        additional_instruction: [...current, instruction],
      });
    } else {
      toast.warning(`${instruction.display} ${t("is_already_selected")}`);
    }
  };

  const removeInstruction = (dosageIdx: number, instructionCode: string) => {
    const current = getInstructions(dosageIdx);
    handleUpdateDosageInstruction(dosageIdx, {
      additional_instruction: current.filter(
        (item) => item.code !== instructionCode,
      ),
    });
  };

  interface DosageDialogProps {
    dosageRange: DoseRange;
    dosageIndex: number;
  }

  const DosageDialog: React.FC<DosageDialogProps> = ({
    dosageRange,
    dosageIndex,
  }) => {
    const [localDoseRange, setLocalDoseRange] =
      useState<DoseRange>(dosageRange);

    return (
      <div className="flex flex-col gap-3">
        <div className="font-medium text-base">{t("taper_titrate_dosage")}</div>
        <div>
          <Label className="mb-1.5">{t("start_dose")}</Label>
          <ComboboxQuantityInput
            quantity={localDoseRange.low}
            onChange={(value) => {
              if (value) {
                setLocalDoseRange((prev) => ({
                  ...prev,
                  low: value,
                  high: {
                    ...prev.high,
                    unit: value.unit || prev.high.unit,
                  },
                }));
              }
            }}
            disabled={disabled || isReadOnly}
            className="lg:max-w-[200px]"
          />
        </div>
        <div>
          <Label className="mb-1.5">{t("end_dose")}</Label>
          <ComboboxQuantityInput
            quantity={localDoseRange.high}
            onChange={(value) => {
              if (value) {
                setLocalDoseRange((prev) => ({
                  ...prev,
                  high: value,
                  low: {
                    ...prev.low,
                    unit: value.unit || prev.low.unit,
                  },
                }));
              }
            }}
            disabled={disabled || !localDoseRange.low.value || isReadOnly}
            className="lg:max-w-[200px]"
          />
        </div>
        <div className="flex justify-end gap-2">
          <Button
            variant="outline"
            onClick={() => {
              handleUpdateDosageInstruction(dosageIndex, {
                dose_and_rate: undefined,
              });
              setShowDosageDialog(null);
            }}
          >
            {t("clear")}
          </Button>
          <Button
            onClick={() => {
              handleUpdateDosageInstruction(dosageIndex, {
                dose_and_rate: {
                  type: "ordered",
                  dose_range: localDoseRange,
                },
              });
              setShowDosageDialog(null);
            }}
            disabled={
              !localDoseRange.low.value ||
              !localDoseRange.high.value ||
              !localDoseRange.low.unit ||
              !localDoseRange.high.unit ||
              isReadOnly
            }
          >
            {t("save")}
          </Button>
        </div>
      </div>
    );
  };

  const handleDoseRangeClick = (dosageIndex: number) => {
    const instruction = medication.dosage_instruction[dosageIndex] || {};
    const dose_quantity = instruction?.dose_and_rate?.dose_quantity;

    if (dose_quantity) {
      handleUpdateDosageInstruction(dosageIndex, {
        dose_and_rate: {
          type: "ordered",
          dose_quantity: undefined,
          dose_range: {
            low: dose_quantity,
            high: dose_quantity,
          },
        },
      });
    }
    setShowDosageDialog(dosageIndex);
  };

  // Share desktop row heights so a wrapped dose stays aligned with its
  // frequency, dates and instructions across all dosage steps.
  const stepColumn =
    "p-1 lg:grid lg:grid-cols-1 lg:grid-rows-subgrid lg:border-r border-gray-200 overflow-hidden";
  return (
    <div
      style={
        desktopLayout
          ? {
              gridTemplateRows: `repeat(${Math.max(1, medication.dosage_instruction.length)}, auto)`,
            }
          : undefined
      }
      className={cn(
        "grid grid-cols-1 border-b border-gray-200 hover:bg-gray-50/50 space-y-3 lg:space-y-0 lg:[&>*]:row-span-full",
        showAdvancedFields
          ? "lg:grid-cols-[280px_220px_180px_200px_40px_300px_180px_250px_180px_160px_220px_280px_180px_48px]"
          : "lg:grid-cols-[280px_220px_180px_200px_40px_180px_48px]",
        {
          "opacity-40 pointer-events-none": disabled,
        },
      )}
    >
      {/* Medicine Name */}
      {desktopLayout && (
        <div
          className={cn(
            "lg:p-4 lg:px-2 lg:py-1 flex flex-col lg:col-span-1 lg:border-r border-gray-200 font-medium overflow-hidden text-sm",
            isReadOnly ? "justify-center" : "justify-between",
          )}
        >
          <span
            className={cn(
              "wrap-break-word line-clamp-2 hidden lg:block",
              disabled &&
                medication.status !== "entered_in_error" &&
                "line-through",
            )}
          >
            {displayMedicationName(medication)}
          </span>
          {!isReadOnly && (
            <Button
              variant="ghost"
              type="button"
              className="h-auto w-auto p-1 text-[10px] text-gray-400 hover:text-primary-600 transition-colors self-end mt-0.5"
              onClick={handleAddDosageInstruction}
              aria-label={t("add_dosage_step")}
            >
              <PlusIcon className="size-3" />
            </Button>
          )}
        </div>
      )}
      {/* Dosage */}
      <div className={stepColumn}>
        <Label className="mb-1.5 block text-sm lg:hidden">
          {t("dosage")}
          <span className="text-red-500 ml-0.5">*</span>
        </Label>
        {medication.dosage_instruction.map((di, dIdx) => {
          const fieldKey = `dosage_instruction[${dIdx}].dose`;
          const isMultiple = medication.dosage_instruction.length > 1;
          return (
            <div key={dIdx}>
              {isMultiple && dIdx > 0 && (
                <div className="border-t border-dashed border-gray-300 my-1" />
              )}
              <div className="flex items-center justify-between gap-1">
                <div className="flex-1 min-w-0">
                  {di?.dose_and_rate?.dose_range ? (
                    <Button
                      variant="outline"
                      type="button"
                      onClick={() => setShowDosageDialog(dIdx)}
                      className={cn(
                        "h-auto min-h-10 w-full justify-start whitespace-normal wrap-anywhere px-2 py-0.5 text-left text-sm leading-4 font-normal",
                        hasError(fieldKey) && "border-red-500",
                      )}
                      disabled={disabled || isReadOnly}
                    >
                      {formatDoseForInput(di.dose_and_rate)}
                    </Button>
                  ) : (
                    <>
                      <div
                        className={cn(
                          hasError(fieldKey) &&
                            "border border-red-500 rounded-md",
                        )}
                      >
                        <ComboboxQuantityInput
                          quantity={di?.dose_and_rate?.dose_quantity}
                          onChange={(value) => {
                            if (value) {
                              handleUpdateDosageInstruction(dIdx, {
                                dose_and_rate: {
                                  type: "ordered",
                                  dose_quantity: value,
                                  dose_range: undefined,
                                },
                              });
                            } else {
                              handleUpdateDosageInstruction(dIdx, {
                                dose_and_rate: undefined,
                              });
                            }
                          }}
                          disabled={disabled || isReadOnly}
                          className="lg:max-w-[200px]"
                        />
                      </div>
                    </>
                  )}
                </div>
                <div className="flex items-center">
                  <div className="flex items-end">
                    <Button
                      variant="ghost"
                      type="button"
                      className="h-auto p-0 size-3 rounded-full hover:bg-transparent text-gray-500"
                      onClick={() => handleDoseRangeClick(dIdx)}
                      aria-label={t("configure_dose_range")}
                      disabled={disabled || isReadOnly}
                    >
                      <Pipette className="size-3" />
                    </Button>
                  </div>
                  {isMultiple && !isReadOnly && (
                    <Button
                      variant="ghost"
                      type="button"
                      className="h-auto w-auto p-1 shrink-0 text-gray-500 hover:text-red-500 transition-colors ml-1"
                      onClick={() => handleRemoveDosageInstruction(dIdx)}
                      aria-label={t("remove_dosage_step")}
                      title={t("remove_dosage_step")}
                    >
                      <Trash2 className="size-3" />
                    </Button>
                  )}
                </div>
              </div>
              <FieldError
                fieldKey={fieldKey}
                questionId={questionId}
                errors={errors}
                index={index}
              />

              {di?.dose_and_rate?.dose_range &&
                (desktopLayout ? (
                  <Popover
                    open={showDosageDialog === dIdx}
                    onOpenChange={(open) =>
                      setShowDosageDialog(open ? dIdx : null)
                    }
                  >
                    <PopoverTrigger asChild>
                      <div className="w-full" />
                    </PopoverTrigger>
                    <PopoverContent className="w-55 p-4" align="start">
                      <DosageDialog
                        dosageRange={di.dose_and_rate.dose_range}
                        dosageIndex={dIdx}
                      />
                    </PopoverContent>
                  </Popover>
                ) : (
                  <Dialog
                    open={showDosageDialog === dIdx}
                    onOpenChange={(open) =>
                      setShowDosageDialog(open ? dIdx : null)
                    }
                  >
                    <DialogContent>
                      <DosageDialog
                        dosageRange={di.dose_and_rate.dose_range}
                        dosageIndex={dIdx}
                      />
                    </DialogContent>
                  </Dialog>
                ))}
            </div>
          );
        })}
      </div>
      {/* Frequency */}
      <div className={cn(stepColumn, "lg:px-2")}>
        <Label className="mb-1.5 block text-sm lg:hidden">
          {t("frequency")}
          <span className="text-red-500 ml-0.5">*</span>
        </Label>
        {medication.dosage_instruction.map((di, dIdx) => {
          const fieldKey = `dosage_instruction[${dIdx}].frequency`;
          return (
            <div key={dIdx}>
              {medication.dosage_instruction.length > 1 && dIdx > 0 && (
                <div className="border-t border-dashed border-gray-300 my-1" />
              )}
              <DosageFrequencyInput
                dosageInstruction={di}
                onDosageInstructionChange={(updates) =>
                  handleUpdateDosageInstruction(dIdx, updates)
                }
                disabled={disabled || isReadOnly}
                hasError={hasError(fieldKey)}
              />
              <FieldError
                fieldKey={fieldKey}
                questionId={questionId}
                errors={errors}
                index={index}
              />
            </div>
          );
        })}
      </div>
      {/* Duration */}
      <div className={cn(stepColumn, "lg:px-2")}>
        <Label className="mb-1.5 block text-sm lg:hidden">
          {t("duration")}
        </Label>
        {medication.dosage_instruction.map((di, dIdx) => {
          const fieldKey = `dosage_instruction[${dIdx}].duration`;
          const periodIssue = getCopiedPeriodIssue(medication, dIdx);
          const bounds = getTimingBounds(di?.timing?.repeat);
          // Any pick in this field is the prescriber's decision on its dates,
          // except keeping dates that have already ended.
          const updateDuration = (
            updates: Partial<MedicationRequestDosageInstruction>,
            next?: TimingBounds,
          ) =>
            handleUpdateDosageInstruction(dIdx, updates, {
              unconfirmed_period_indexes:
                next?.type === "period" && hasPeriodEnded(next.value)
                  ? medication.unconfirmed_period_indexes
                  : medication.unconfirmed_period_indexes?.filter(
                      (i) => i !== dIdx,
                    ),
            });
          return (
            <div key={dIdx}>
              {medication.dosage_instruction.length > 1 && dIdx > 0 && (
                <div className="border-t border-dashed border-gray-300 my-1" />
              )}
              <DurationInput
                value={bounds}
                onChange={(next) => {
                  if (di?.as_needed_boolean && !next) {
                    // An as-needed order without a course has no schedule;
                    // a repeat without a bound would be rejected on save.
                    updateDuration({ timing: undefined }, next);
                  } else if (di?.timing) {
                    updateDuration(
                      {
                        timing: {
                          ...di.timing,
                          repeat: {
                            ...di.timing.repeat,
                            ...timingBoundsToRepeat(next),
                          },
                        },
                      },
                      next,
                    );
                  } else if (di?.text && sumManSlots(di.text) !== null) {
                    // Text M-A-N dosage: keep the frequency derived from the
                    // pattern (e.g. 1-0-1) for every bound type, then apply the
                    // chosen duration / range / period.
                    const base = buildTimingForTextDosage(di.text, {
                      value: "0",
                      unit: "d",
                    });
                    updateDuration(
                      {
                        timing: {
                          ...base,
                          repeat: {
                            ...base.repeat,
                            ...timingBoundsToRepeat(next),
                          },
                        },
                      },
                      next,
                    );
                  } else {
                    updateDuration(
                      {
                        timing: {
                          repeat: {
                            frequency: 1,
                            period: "1",
                            period_unit: "d",
                            ...timingBoundsToRepeat(next),
                          },
                        },
                      },
                      next,
                    );
                  }
                }}
                // As-needed orders have no schedule, unless one already has a
                // course (e.g. copied fixed dates): keep that editable.
                disabled={
                  disabled || isReadOnly || (di?.as_needed_boolean && !bounds)
                }
                hasError={hasError(fieldKey)}
                className={cn(
                  periodIssue && !hasError(fieldKey) && "border-amber-500",
                )}
              />
              <FieldError
                fieldKey={fieldKey}
                questionId={questionId}
                errors={errors}
                index={index}
              />
              {periodIssue && !hasError(fieldKey) && (
                <div className="text-sm text-amber-700 mt-1">
                  {t(periodIssue)}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {/* Clickable expand/collapse bar column - Desktop only */}
      {desktopLayout && (
        <Button
          type="button"
          variant="ghost"
          className={cn(
            "h-full rounded-none px-0",
            cn(
              "lg:border-r border-gray-200 cursor-pointer transition-colors flex items-center justify-center",
              showAdvancedFields
                ? "bg-primary-50 hover:bg-primary-100"
                : "bg-gray-100 hover:bg-gray-200",
            ),
          )}
          onClick={onToggleAdvanced}
          title={
            showAdvancedFields
              ? t("hide_advanced_fields")
              : t("show_advanced_fields")
          }
        >
          {showAdvancedFields ? (
            <ChevronsDownUp className="h-4 w-4 text-primary-600 rotate-90" />
          ) : (
            <ChevronsUpDown className="h-4 w-4 text-gray-500 rotate-90" />
          )}
        </Button>
      )}
      {/* Advanced Fields - Desktop: inserted between bar and notes when expanded */}
      {showAdvancedFields && desktopLayout && (
        <>
          {/* Instructions */}
          <div className={cn(stepColumn, "lg:px-2")}>
            {medication.dosage_instruction.map((di, dIdx) => (
              <div key={dIdx}>
                {medication.dosage_instruction.length > 1 && dIdx > 0 && (
                  <div className="border-t border-dashed border-gray-300 my-1" />
                )}
                {di?.as_needed_boolean ? (
                  <div className="space-y-1">
                    <ValueSetSelect
                      system="system-as-needed-reason"
                      value={di?.as_needed_for || null}
                      placeholder={t("select_prn_reason")}
                      onSelect={(value) => {
                        handleUpdateDosageInstruction(dIdx, {
                          as_needed_for: value || undefined,
                        });
                      }}
                      disabled={disabled || isReadOnly}
                    />
                    <InstructionsPopover
                      currentInstructions={getInstructions(dIdx)}
                      removeInstruction={(code) =>
                        removeInstruction(dIdx, code)
                      }
                      addInstruction={(inst) => addInstruction(dIdx, inst)}
                      isReadOnly={isReadOnly}
                      disabled={disabled}
                    />
                  </div>
                ) : (
                  <InstructionsPopover
                    currentInstructions={getInstructions(dIdx)}
                    removeInstruction={(code) => removeInstruction(dIdx, code)}
                    addInstruction={(inst) => addInstruction(dIdx, inst)}
                    isReadOnly={isReadOnly}
                    disabled={disabled}
                  />
                )}
              </div>
            ))}
          </div>
          {/* Route */}
          <div className={cn(stepColumn, "lg:px-2")}>
            {medication.dosage_instruction.map((di, dIdx) => (
              <div key={dIdx}>
                {medication.dosage_instruction.length > 1 && dIdx > 0 && (
                  <div className="border-t border-dashed border-gray-300 my-1" />
                )}
                <ValueSetSelect
                  system="system-route"
                  value={di?.route}
                  onSelect={(route) =>
                    handleUpdateDosageInstruction(dIdx, { route })
                  }
                  placeholder={t("select_route")}
                  disabled={disabled || isReadOnly}
                />
              </div>
            ))}
          </div>
          {/* Site */}
          <div className={cn(stepColumn, "lg:px-2")}>
            {medication.dosage_instruction.map((di, dIdx) => (
              <div key={dIdx}>
                {medication.dosage_instruction.length > 1 && dIdx > 0 && (
                  <div className="border-t border-dashed border-gray-300 my-1" />
                )}
                <ValueSetSelect
                  system="system-body-site"
                  value={di?.site}
                  onSelect={(site) =>
                    handleUpdateDosageInstruction(dIdx, { site })
                  }
                  placeholder={t("select_site")}
                  disabled={disabled || isReadOnly}
                />
              </div>
            ))}
          </div>
          {/* Method */}
          <div className={cn(stepColumn, "lg:px-2")}>
            {medication.dosage_instruction.map((di, dIdx) => (
              <div key={dIdx}>
                {medication.dosage_instruction.length > 1 && dIdx > 0 && (
                  <div className="border-t border-dashed border-gray-300 my-1" />
                )}
                <ValueSetSelect
                  system="system-administration-method"
                  value={di?.method}
                  onSelect={(method) =>
                    handleUpdateDosageInstruction(dIdx, { method })
                  }
                  placeholder={t("select_method")}
                  disabled={disabled || isReadOnly}
                  count={20}
                />
              </div>
            ))}
          </div>
          {/* Intent */}
          <div className="lg:px-2 lg:py-1 p-1 lg:border-r border-gray-200 overflow-hidden">
            <Select
              value={medication.intent}
              onValueChange={(value: MedicationRequestIntent) =>
                onUpdate?.({ intent: value })
              }
              disabled={disabled || isReadOnly}
            >
              <SelectTrigger className="h-9 text-sm capitalize">
                <SelectValue
                  className="capitalize"
                  placeholder={t("select_intent")}
                />
              </SelectTrigger>
              <SelectContent>
                {MEDICATION_REQUEST_INTENT.map((intent) => (
                  <SelectItem
                    key={intent}
                    value={intent}
                    className="capitalize"
                  >
                    {intent.replace(/_/g, " ")}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {/* Authored On */}
          <div className="lg:px-1 lg:py-1 p-1 lg:border-r border-gray-200 overflow-hidden">
            <CombinedDatePicker
              value={
                medication.authored_on
                  ? new Date(medication.authored_on)
                  : undefined
              }
              onChange={(date) =>
                onUpdate?.({ authored_on: date?.toISOString() })
              }
              disabled={disabled || isReadOnly}
              blockDate={(date) => date > new Date()}
            />
          </div>
          {/* Requester */}
          <div className="lg:px-1 lg:py-1 p-1 lg:border-r border-gray-200 overflow-hidden flex gap-1">
            <UserSelector
              selected={medication.requester}
              onChange={(user) => {
                onUpdate?.({ requester: user });
              }}
              placeholder={t("select_requester")}
              facilityId={facilityId}
              disabled={disabled || isReadOnly}
            />
            {showCopyRequester && medication.requester && (
              <Button
                variant="ghost"
                size="icon"
                onClick={() => onCopyRequesterToAll?.(medication.requester!)}
                disabled={disabled || isReadOnly}
                title={t("copy_requester_to_all")}
              >
                <CopyPlus className="size-4" />
              </Button>
            )}
          </div>
        </>
      )}
      {/* Notes - Always visible on desktop, at the end before remove button */}
      <div className="lg:px-2 lg:py-1 p-1 lg:border-r border-gray-200 overflow-hidden">
        <Label className="mb-1.5 block text-sm lg:hidden">{t("note")}</Label>
        <Input
          value={medication.note || ""}
          onChange={(e) => onUpdate?.({ note: e.target.value })}
          placeholder={t("additional_notes")}
          disabled={disabled}
          className="text-base sm:text-sm"
        />
      </div>

      {/* Mobile Advanced Fields - Collapsible section */}
      {!desktopLayout && (
        <div className="col-span-1 mt-2">
          <Collapsible
            open={showMobileAdvanced}
            onOpenChange={setShowMobileAdvanced}
          >
            <CollapsibleTrigger asChild>
              <Button
                variant="ghost"
                className="w-full justify-between text-gray-600 hover:text-gray-900 hover:bg-gray-100"
              >
                <span className="flex items-center gap-2">
                  <SlidersHorizontal className="h-4 w-4" />
                  {t("advanced_fields")}
                </span>
                {showMobileAdvanced ? (
                  <ChevronsDownUp className="h-4 w-4" />
                ) : (
                  <ChevronsUpDown className="h-4 w-4" />
                )}
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent className="space-y-2 pt-2">
              {medication.dosage_instruction.map((di, dIdx) => (
                <div key={dIdx} className="space-y-2">
                  {medication.dosage_instruction.length > 1 && (
                    <div className="flex items-center gap-1.5 px-1">
                      <span className="text-[10px] font-medium text-gray-400 bg-gray-100 px-1.5 py-0.5 rounded">
                        #{dIdx + 1}
                      </span>
                      {dIdx > 0 && (
                        <div className="flex-1 border-t border-dashed border-gray-300" />
                      )}
                    </div>
                  )}
                  {/* Instructions */}
                  <div className="p-1">
                    <Label className="mb-1.5 block text-sm">
                      {t("instructions")}
                    </Label>
                    {di?.as_needed_boolean ? (
                      <div className="space-y-2">
                        <ValueSetSelect
                          system="system-as-needed-reason"
                          value={di?.as_needed_for || null}
                          placeholder={t("select_prn_reason")}
                          onSelect={(value) => {
                            handleUpdateDosageInstruction(dIdx, {
                              as_needed_for: value || undefined,
                            });
                          }}
                          disabled={disabled || isReadOnly}
                        />
                        <InstructionsPopover
                          currentInstructions={getInstructions(dIdx)}
                          removeInstruction={(code) =>
                            removeInstruction(dIdx, code)
                          }
                          addInstruction={(inst) => addInstruction(dIdx, inst)}
                          isReadOnly={isReadOnly}
                          disabled={disabled}
                        />
                      </div>
                    ) : (
                      <InstructionsPopover
                        currentInstructions={getInstructions(dIdx)}
                        removeInstruction={(code) =>
                          removeInstruction(dIdx, code)
                        }
                        addInstruction={(inst) => addInstruction(dIdx, inst)}
                        isReadOnly={isReadOnly}
                        disabled={disabled}
                      />
                    )}
                  </div>
                  {/* Route */}
                  <div className="p-1">
                    <Label className="mb-1.5 block text-sm">{t("route")}</Label>
                    <ValueSetSelect
                      system="system-route"
                      value={di?.route}
                      onSelect={(route) =>
                        handleUpdateDosageInstruction(dIdx, { route })
                      }
                      placeholder={t("select_route")}
                      disabled={disabled || isReadOnly}
                    />
                  </div>
                  {/* Site */}
                  <div className="p-1">
                    <Label className="mb-1.5 block text-sm">{t("site")}</Label>
                    <ValueSetSelect
                      system="system-body-site"
                      value={di?.site}
                      onSelect={(site) =>
                        handleUpdateDosageInstruction(dIdx, { site })
                      }
                      placeholder={t("select_site")}
                      disabled={disabled || isReadOnly}
                    />
                  </div>
                  {/* Method */}
                  <div className="p-1">
                    <Label className="mb-1.5 block text-sm">
                      {t("method")}
                    </Label>
                    <ValueSetSelect
                      system="system-administration-method"
                      value={di?.method}
                      onSelect={(method) =>
                        handleUpdateDosageInstruction(dIdx, { method })
                      }
                      placeholder={t("select_method")}
                      disabled={disabled || isReadOnly}
                      count={20}
                    />
                  </div>
                </div>
              ))}
              {/* Intent */}
              <div className="p-1">
                <Label className="mb-1.5 block text-sm">{t("intent")}</Label>
                <Select
                  value={medication.intent}
                  onValueChange={(value: MedicationRequestIntent) =>
                    onUpdate?.({ intent: value })
                  }
                  disabled={disabled || isReadOnly}
                >
                  <SelectTrigger className="text-sm capitalize">
                    <SelectValue
                      className="capitalize"
                      placeholder={t("select_intent")}
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {MEDICATION_REQUEST_INTENT.map((intent) => (
                      <SelectItem
                        key={intent}
                        value={intent}
                        className="capitalize"
                      >
                        {intent.replace(/_/g, " ")}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {/* Authored On */}
              <div className="p-1">
                <Label className="mb-1.5 block text-sm">
                  {t("authored_on")}
                </Label>
                <CombinedDatePicker
                  value={
                    medication.authored_on
                      ? new Date(medication.authored_on)
                      : undefined
                  }
                  onChange={(date) =>
                    onUpdate?.({ authored_on: date?.toISOString() })
                  }
                  disabled={disabled || isReadOnly}
                  blockDate={(date) => date > new Date()}
                />
              </div>
              {/* Requester */}
              <div className="p-1">
                <Label className="mb-1.5 block text-sm">{t("requester")}</Label>
                <div className="flex gap-1">
                  <UserSelector
                    selected={medication.requester}
                    onChange={(user) => {
                      onUpdate?.({ requester: user });
                    }}
                    placeholder={t("select_requester")}
                    facilityId={facilityId}
                    disabled={disabled || isReadOnly}
                  />
                  {showCopyRequester && medication.requester && (
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() =>
                        onCopyRequesterToAll?.(medication.requester!)
                      }
                      disabled={disabled || isReadOnly}
                      title={t("copy_requester_to_all")}
                    >
                      <CopyPlus className="size-4" />
                    </Button>
                  )}
                </div>
              </div>
            </CollapsibleContent>
          </Collapsible>
        </div>
      )}

      {/* Actions Dropdown */}
      <div className="hidden lg:flex lg:px-2 lg:py-1 items-center justify-center sticky right-0 bg-white shadow-[-12px_0_15px_-4px_rgba(0,0,0,0.15)] w-12">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              disabled={disabled}
              className="size-8"
              aria-label={t("medication_actions")}
            >
              <MoreVerticalIcon className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {onAddToTemplate && (
              <>
                <DropdownMenuItem
                  onClick={() => onAddToTemplate(medication)}
                  className="cursor-pointer"
                >
                  {t("add_to_template")}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
              </>
            )}
            <DropdownMenuItem
              onClick={onRemove}
              className="text-red-500 cursor-pointer"
            >
              {t("remove")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
};
