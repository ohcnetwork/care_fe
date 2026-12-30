import { ComponentProps, useEffect, useEffectEvent } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";

import { usePendingAnswer } from "@/components/QuestionnaireV2/form/pendingAnswers";
import { ReferralQuestionnaire } from "@/types/emr/referral/referral";

import { ReferralQuestionnaireForm } from "./ReferralQuestionnaireForm";
import { useReferralRequestForms } from "./useReferralRequestForms";

interface ReferralRequestFormProps extends Omit<
  ComponentProps<typeof ReferralQuestionnaireForm>,
  "questionnaire"
> {
  availabilityId: string;
  questionnaire?: ReferralQuestionnaire;
  onQuestionnaireChange: (questionnaire: ReferralQuestionnaire) => void;
}

export function ReferralRequestForm({
  availabilityId,
  questionnaire,
  onQuestionnaireChange,
  ...props
}: ReferralRequestFormProps) {
  const { t } = useTranslation();
  const { data, isPending, isError, refetch } =
    useReferralRequestForms(availabilityId);
  usePendingAnswer(isPending);
  const unavailable = !isPending && !questionnaire;
  const reportUnavailable = useEffectEvent(() => props.onReadyChange?.(false));
  useEffect(() => {
    if (unavailable) reportUnavailable();
  }, [unavailable]);
  const questionnaires = data?.results ?? [];

  if (isPending) {
    return (
      <p role="status" className="flex items-center gap-2 py-6 text-sm">
        <Spinner className="size-4 animate-spin" />
        {t("loading")}
      </p>
    );
  }

  if (isError) {
    return (
      <div className="space-y-2">
        <FieldError>{t("referral_forms_load_failed")}</FieldError>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => refetch()}
        >
          {t("try_again")}
        </Button>
      </div>
    );
  }

  if (!questionnaire) {
    return (
      <p className="text-sm text-muted-foreground">
        {t("referral_no_request_form")}
      </p>
    );
  }

  return (
    <>
      {questionnaires.length > 1 && (
        <Field>
          <FieldLabel htmlFor={`${props.formId}-questionnaire`}>
            {t("referral_request_form")}
          </FieldLabel>
          <Select
            value={questionnaire.id}
            onValueChange={(value) => {
              const next = questionnaires.find((item) => item.id === value);
              if (next && next.id !== questionnaire.id)
                onQuestionnaireChange(next);
            }}
          >
            <SelectTrigger id={`${props.formId}-questionnaire`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {questionnaires.map((item) => (
                <SelectItem key={item.id} value={item.id}>
                  {item.title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      )}
      <ReferralQuestionnaireForm
        key={`${availabilityId}-${questionnaire.id}`}
        questionnaire={questionnaire}
        {...props}
      />
    </>
  );
}
