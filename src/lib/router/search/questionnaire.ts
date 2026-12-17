import { z } from "zod";

import {
  searchAppPath,
  searchEnum,
  searchPositiveInt,
  searchString,
} from "@/lib/router/search/fields";
import { QuestionnaireResponseStatus } from "@/types/questionnaire/questionnaireResponse";

/**
 * The questionnaire fill page, and the question types that read the URL
 * (encounter, medication request).
 */
export const questionnaireFillSearch = z.object({
  /** The id of a server draft to continue. */
  continue_draft: searchString(),
  resume_local_draft: searchEnum(["true", "false"]),
  /** The id of a prescription that the medication request question edits. */
  prescription: searchString(),
  toDischarge: searchEnum(["true", "false"]),
  /**
   * The encounter page that the fill page returns to. The page checks it
   * with `encounterPageKeySchema`.
   */
  return_page: searchString(),
  /**
   * An app path that Close and a finished submission return to, such as a
   * plugin page that opened the form. Wins over `return_page`.
   */
  return_to: searchAppPath(),
  /**
   * The id of a completed response to edit. The form opens with its
   * answers, and saving marks it as entered in error.
   */
  edit_response: searchString(),
});

/** The responses of a facility, a location or a device. */
export const resourceResponseListSearch = z.object({
  page: searchPositiveInt(),
  /** The id of the selected response. */
  response: searchString(),
  /** A questionnaire id. */
  questionnaire: searchString(),
  questionnaire_title: searchString(),
  /** A user id. */
  created_by: searchString(),
  creator_name: searchString(),
  status: searchEnum(QuestionnaireResponseStatus),
});
