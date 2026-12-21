import careConfig from "@careConfig";

import type { StoredAnswer } from "@/components/QuestionnaireV2/shared/storedAnswers";
import type { StructuredBatchEntry } from "@/components/QuestionnaireV2/structured/types";

import type { QuestionnaireResponse } from "@/types/questionnaire/form";
import type { QuestionnaireRead } from "@/types/questionnaire/questionnaire";
import {
  type QuestionnaireResponse as SubmittedResponse,
  QuestionnaireResponseStatus,
} from "@/types/questionnaire/questionnaireResponse";

import { copyLastResponses } from "./copyLast";

/**
 * Editing a submitted response (`?edit_response=`).
 *
 * The backend cannot change the answers of a response: it creates
 * observations from them on submit. An edit therefore submits the corrected
 * answers as a new response and, in the same atomic batch, marks the original
 * as entered in error, which also marks its observations as entered in error.
 */

export type EditedResponseState =
  /** Already entered in error (corrected before, or voided). */
  | { kind: "not_editable" }
  /** A response to another questionnaire, encounter or patient. */
  | { kind: "mismatch" }
  | {
      kind: "ready";
      /** The original answers, as responses for the live form. */
      responses: Record<string, QuestionnaireResponse>;
      /** Answers the current questionnaire can no longer hold. */
      skipped: number;
    };

/** The questionnaire a response is edited with: the current version of the
 *  one it was submitted against. */
export function editableQuestionnaireId(response: SubmittedResponse) {
  return (
    response.questionnaire_latest_revision_id ?? response.questionnaire?.id
  );
}

/**
 * Whether the backend lets this user mark the response as entered in error,
 * which an edit does. Users who are not superusers may do so only for a
 * while after the response was submitted.
 */
export function isWithinEditWindow(
  createdDate: string,
  isSuperuser: boolean,
  now = Date.now(),
) {
  if (isSuperuser) return true;
  const windowMs = careConfig.questionnaireResponseEditWindowMinutes * 60_000;
  return now - new Date(createdDate).getTime() <= windowMs;
}

export function parseEditedResponse(
  response: SubmittedResponse,
  questionnaire: Pick<QuestionnaireRead, "id" | "questions">,
  encounterId: string | undefined,
): EditedResponseState {
  if (response.status !== QuestionnaireResponseStatus.Completed) {
    return { kind: "not_editable" };
  }
  // The URL is shareable: a response must be edited where it was filled.
  if (
    !response.questionnaire ||
    editableQuestionnaireId(response) !== questionnaire.id ||
    (response.encounter ?? undefined) !== encounterId
  ) {
    return { kind: "mismatch" };
  }
  const { responses, skipped } = copyLastResponses(
    questionnaire.questions,
    response.responses as unknown as StoredAnswer[],
    response.questionnaire.questions,
    { keepTakenAt: true },
  );
  return { kind: "ready", responses, skipped };
}

/** The batch entry that marks the edited response as entered in error. */
export function enteredInErrorRequest(
  patientId: string,
  responseId: string,
): StructuredBatchEntry {
  return {
    url: `/api/v1/patient/${patientId}/questionnaire_response/${responseId}/`,
    method: "PUT",
    reference_id: editedResponseReferenceId(responseId),
    body: { status: QuestionnaireResponseStatus.EnteredInError },
  };
}

export function editedResponseReferenceId(responseId: string) {
  return `questionnaire_response:${responseId}`;
}
