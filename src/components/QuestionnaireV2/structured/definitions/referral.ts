import { t } from "i18next";

import { collectQuestionErrors } from "@/components/QuestionnaireV2/form/validation";
import { ReferralInput } from "@/components/QuestionnaireV2/structured/inputs/ReferralInput";
import type { StructuredTypeDefinition } from "@/components/QuestionnaireV2/structured/types";
import { structuredReferenceId } from "@/components/QuestionnaireV2/structured/types";
import { serializeReferralResponses } from "@/components/Referral/referralQuestionnaireUtils";

import type {
  CreateReferralQuestion,
  ReferralCreate,
} from "@/types/emr/referral/referral";
import referralApi from "@/types/emr/referral/referralApi";
import { validateFields } from "@/types/questionnaire/validation";

function requestFormError({
  availability: { name },
  questionnaire,
  formReady,
  responses,
}: CreateReferralQuestion): string | undefined {
  // Answers that are not on screen are never sent.
  if (!questionnaire || !formReady)
    return t("referral_request_form_unavailable", { name });
  const { questions } = questionnaire;
  const unanswered = collectQuestionErrors(questions, responses, t, {
    questionnaire,
    subject: {},
    renderFailed: new Set(),
  });
  if (unanswered.length > 0) return t("referral_check_required_answers");
  // The backend refuses a request form without a single answer.
  if (serializeReferralResponses(questions, responses).length === 0)
    return t("referral_request_form_empty", { name });
}

export const referralDefinition: StructuredTypeDefinition<"referral"> = {
  type: "referral",
  component: ReferralInput,
  requires: ["patientId"],
  subjects: ["patient", "encounter"],
  draftPolicy: "serialize",
  validate: (referrals, questionId) =>
    referrals.flatMap((referral, index) => {
      const error = requestFormError(referral);
      return [
        ...validateFields(
          { title: referral.title.trim() },
          questionId,
          { TITLE: { key: "title", required: true } },
          index,
        ),
        ...(error
          ? [{ question_id: questionId, index, field_key: "form", error }]
          : []),
      ];
    }),
  buildRequests: async (
    referrals,
    { patientId, encounterId, questionId, path },
  ) =>
    referrals.map(
      ({ availability, title, note, questionnaire, responses }) => ({
        url: referralApi.create.path,
        method: referralApi.create.method,
        body: {
          availability: availability.id,
          patient: patientId!,
          ...(encounterId ? { encounter: encounterId } : {}),
          title: title.trim(),
          note: note.trim(),
          questionnaire: questionnaire!.id,
          questionnaire_response: {
            results: serializeReferralResponses(
              questionnaire!.questions,
              responses,
            ),
          },
        } satisfies ReferralCreate,
        reference_id: structuredReferenceId("referral", questionId, path),
      }),
    ),
};
