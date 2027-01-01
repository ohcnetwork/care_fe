import i18next from "i18next";

import { formatDosage, formatDuration } from "@/components/Medicine/utils";
import {
  buildMedicationForTemplate,
  validateMedicationRequestQuestion,
} from "@/components/Questionnaire/QuestionTypes/MedicationRequestQuestion";
import {
  applyRequesterToNewRows,
  copySavedDosageSteps,
  sharedNewRowRequester,
  templateMedications,
  templateMetaForRanges,
} from "@/components/Questionnaire/QuestionTypes/medicationRequestUtils";

import { medicationRequestDefinition } from "@/components/QuestionnaireV2/structured/definitions/medicationRequest";

import {
  formatTimingBounds,
  getDosageInstructionWindows,
  getMedicationActiveWindow,
  MedicationRequestCreate,
  MedicationRequestDosageInstruction,
  MedicationRequestRead,
  parseTypedBounds,
  rangeDraftError,
} from "@/types/emr/medicationRequest/medicationRequest";

import { UserReadMinimal } from "@/types/user/user";

import en from "../../../public/locale/en.json";

await i18next.init({
  lng: "en-IN",
  fallbackLng: "en",
  resources: { en: { translation: en } },
});

type Steps = MedicationRequestDosageInstruction[];
const iso = (date?: Date) => date?.toISOString();

/**
 * The schedule and dose code the MAR and the medication form read, for the
 * spec to call with orders as they are saved (old and new).
 */
const schedule = {
  /** Each step's window, as the MAR reads a saved order. */
  windows: (authored_on: string, dosage_instruction: Steps) =>
    getDosageInstructionWindows({ authored_on, dosage_instruction }).map(
      (window) => ({ start: iso(window.start), end: iso(window.end) }),
    ),
  /** The whole order's window, as the MAR dims slots by it. */
  activeWindow: (authored_on: string, dosage_instruction: Steps) => {
    const window = getMedicationActiveWindow({
      authored_on,
      dosage_instruction,
      status: "active",
    } as Pick<
      MedicationRequestRead,
      "authored_on" | "modified_date" | "status" | "dosage_instruction"
    >);
    return { start: iso(window.start), end: iso(window.end) };
  },
  /** The steps a new order (no id) or a saved one sends when saved. */
  saved: async (
    authored_on: string,
    dosage_instruction: Steps,
    id?: string,
  ) => {
    const [request] = await medicationRequestDefinition.buildRequests(
      [{ id, authored_on, dosage_instruction, dirty: true } as never],
      {
        patientId: "patient",
        encounterId: "encounter",
        questionId: "question",
        path: [],
      } as never,
    );
    const body = request.body as {
      datapoints: { dosage_instruction: Steps }[];
    };
    return body.datapoints[0].dosage_instruction;
  },
  copied: (dosage_instruction: Steps) =>
    copySavedDosageSteps(dosage_instruction),
  /** The form's errors for a new order with these steps. */
  errors: (dosage_instruction: Steps, authored_on = new Date().toISOString()) =>
    validateMedicationRequestQuestion(
      [
        {
          status: "active",
          medication: { code: "x", display: "Prednisolone", system: "s" },
          authored_on,
          dosage_instruction,
        } as unknown as MedicationRequestCreate,
      ],
      "question",
    ).map(({ field_key, error }) => ({ field_key, error })),
  /** The ranges or dates the duration field offers for typed text. */
  typed: (text: string) =>
    parseTypedBounds(text).map((bounds) => formatTimingBounds(bounds)),
  /** Why the range editor won't set these, as its i18n key. */
  draftError: (low: string, high: string, unit: string) =>
    rangeDraftError(low, high, unit)?.key,
  /** The steps a template's medicine fills the form with, its `meta` as
   *  stored (none: a template from before ranges were days of the order). */
  fromTemplate: (dosage_instruction: Steps, meta?: Record<string, unknown>) =>
    templateMedications({
      medication_request: [{ dosage_instruction } as never],
      meta,
    })[0].dosage_instruction as Steps,
  /** The `meta` a template is saved with. */
  templateMeta: (meta?: Record<string, unknown>) => templateMetaForRanges(meta),
  /** The steps "Add to template" stores, from a saved order (`id`) or not. */
  template: (dosage_instruction: Steps, id?: string) =>
    buildMedicationForTemplate({
      id,
      authored_on: new Date().toISOString(),
      dosage_instruction,
    } as MedicationRequestCreate).dosage_instruction as Steps,
  dosage: (instruction: MedicationRequestDosageInstruction) =>
    formatDosage(instruction),
  /**
   * "Requester for all entries" on these rows: the rows after, the requester
   * shown for all, and the rows a save then sends (id and requester).
   */
  applyRequester: async (
    medications: MedicationRequestCreate[],
    requester: UserReadMinimal,
  ) => {
    const rows = applyRequesterToNewRows(medications, requester);
    const requests = await medicationRequestDefinition.buildRequests(rows, {
      patientId: "patient",
      encounterId: "encounter",
      questionId: "question",
      path: [],
    } as never);
    const body = requests[0]?.body as
      { datapoints: { id?: string; requester?: string }[] } | undefined;
    return {
      rows: rows.map(({ id, requester, dirty }) => ({
        id,
        requester: requester?.username,
        dirty: !!dirty,
      })),
      shared: sharedNewRowRequester(rows)?.username,
      sent: (body?.datapoints ?? []).map(({ id, requester }) => ({
        id,
        requester,
      })),
    };
  },
  /** A step's duration label, saved ("length", the default) or new. */
  duration: (
    instruction: MedicationRequestDosageInstruction,
    ranges?: "length" | "order",
  ) => formatDuration(instruction, ranges),
};

Object.assign(window, { schedule });
document.body.dataset.ready = "true";
