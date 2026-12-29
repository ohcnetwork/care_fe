import { UserReadMinimal } from "@/types/user/user";

import { QuestionnaireResponse as Response } from "./form";
import { QuestionnaireRead } from "./questionnaire";
import { StructuredQuestionType } from "./structured";

export type StructuredResponseValue = {
  id: string;
  submit_type: "CREATE" | "UPDATE";
};

export enum QuestionnaireResponseStatus {
  Completed = "completed",
  EnteredInError = "entered_in_error",
}

export interface QuestionnaireResponse {
  id: string;
  created_date: string;
  modified_date: string;
  /** The revision the response was submitted against. */
  questionnaire?: QuestionnaireRead;
  /** The current (head) questionnaire of that revision: the one to fill. */
  questionnaire_latest_revision_id?: string | null;
  subject_id: string;
  responses: Response[];
  encounter: string | null;
  status: QuestionnaireResponseStatus;
  structured_responses?: Record<
    StructuredQuestionType,
    StructuredResponseValue
  >;
  created_by: UserReadMinimal;
  updated_by: UserReadMinimal;
}

export interface QuestionnaireResponseUpdate {
  status: QuestionnaireResponseStatus;
}
