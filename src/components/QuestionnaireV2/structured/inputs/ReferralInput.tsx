import { deepEqual } from "@tanstack/react-router";
import { X } from "lucide-react";
import { useId, useLayoutEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

import type { StructuredInputProps } from "@/components/QuestionnaireV2/structured/types";
import { ReferralDestinationPicker } from "@/components/Referral/ReferralDestinationPicker";
import { ReferralRequestForm } from "@/components/Referral/ReferralRequestForm";
import { useReferralRequestForms } from "@/components/Referral/useReferralRequestForms";

import type {
  CreateReferralQuestion,
  ReferralQuestionnaire,
} from "@/types/emr/referral/referral";
import type { QuestionValidationError } from "@/types/questionnaire/batch";

export function ReferralInput({
  response,
  onChange,
  disabled,
  errors,
  patientId,
  encounterId,
  facilityId,
}: StructuredInputProps) {
  const referrals = (response.values[0]?.value ??
    []) as CreateReferralQuestion[];
  // Request forms can report twice before a render, so updates build on the
  // last one. A removed row must not write: the next row has its place.
  const latest = useRef<CreateReferralQuestion[] | null>(null);
  useLayoutEffect(() => {
    latest.current = referrals;
    return () => {
      latest.current = null;
    };
  });
  const update = (
    change: (current: CreateReferralQuestion[]) => CreateReferralQuestion[],
  ) => {
    if (!latest.current) return;
    const value = change(latest.current);
    // Request forms also report on opening, and reopening a draft is no edit.
    if (deepEqual(value, latest.current)) return;
    latest.current = value;
    onChange([{ type: "referral", value }]);
  };

  if (!patientId) return null;
  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-4">
      <ReferralDestinationPicker
        selected={null}
        onSelect={({ id, name, referral_type }) =>
          update((current) => [
            ...current,
            {
              key: Date.now(),
              availability: { id, name, referral_type },
              title: name,
              note: "",
              responses: {},
            },
          ])
        }
      />
      {referrals.map((referral, index) => (
        <ReferralCard
          key={referral.key}
          referral={referral}
          disabled={disabled}
          errors={errors.filter((error) => error.index === index)}
          patientId={patientId}
          encounterId={encounterId}
          facilityId={facilityId}
          onUpdate={(updates) =>
            update((current) =>
              current.map((item) =>
                item.key === referral.key ? { ...item, ...updates } : item,
              ),
            )
          }
          onRemove={() =>
            update((current) =>
              current.filter((item) => item.key !== referral.key),
            )
          }
        />
      ))}
    </fieldset>
  );
}

interface ReferralCardProps {
  referral: CreateReferralQuestion;
  disabled: boolean;
  errors: QuestionValidationError[];
  patientId: string;
  encounterId?: string;
  facilityId?: string;
  onUpdate: (updates: Partial<CreateReferralQuestion>) => void;
  onRemove: () => void;
}

function ReferralCard({
  referral,
  disabled,
  errors,
  patientId,
  encounterId,
  facilityId,
  onUpdate,
  onRemove,
}: ReferralCardProps) {
  const { t } = useTranslation();
  const id = useId();
  const { availability, title, note, responses } = referral;
  const { data } = useReferralRequestForms(availability.id);
  const questionnaire =
    data?.results.find((form) => form.id === referral.questionnaire?.id) ??
    data?.results[0];
  const titleError = errors.find((error) => error.field_key === "title");
  const formError = errors.find((error) => error.field_key === "form");
  // Drafts keep the form, so leave out its author's staff record.
  const storeForm = (
    form: ReferralQuestionnaire | undefined,
    answers: CreateReferralQuestion["responses"],
  ) =>
    onUpdate({
      questionnaire: form && {
        id: form.id,
        subject_type: form.subject_type,
        questions: form.questions,
      },
      responses: answers,
    });

  return (
    <div
      role="group"
      data-referral
      aria-label={availability.name}
      className="space-y-4 rounded-lg border border-border bg-background p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <p className="min-w-0 text-sm font-semibold break-words">
            {availability.name}
          </p>
          <Badge variant="neutral">
            {t(`referral_type_${availability.referral_type}`)}
          </Badge>
        </div>
        <Button
          type="button"
          variant="ghost"
          aria-label={t("remove_name", { name: availability.name })}
          onClick={onRemove}
        >
          <X className="size-4" />
          {t("remove")}
        </Button>
      </div>
      <Field>
        <FieldLabel htmlFor={`${id}-title`}>
          {t("referral_title")}
          <span aria-hidden className="text-destructive">
            *
          </span>
        </FieldLabel>
        <Input
          id={`${id}-title`}
          value={title}
          onChange={(event) => onUpdate({ title: event.target.value })}
          required
          maxLength={255}
          placeholder={t("referral_title_placeholder")}
          aria-invalid={!!titleError}
        />
        {titleError && <FieldError>{titleError.error}</FieldError>}
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-note`}>
          {t("referral_additional_note")}
        </FieldLabel>
        <Textarea
          id={`${id}-note`}
          value={note}
          onChange={(event) => onUpdate({ note: event.target.value })}
          placeholder={t("referral_additional_note_placeholder")}
          rows={2}
        />
      </Field>
      <ReferralRequestForm
        availabilityId={availability.id}
        questionnaire={questionnaire}
        onQuestionnaireChange={(next) => storeForm(next, {})}
        patientId={patientId}
        encounterId={encounterId}
        facilityId={facilityId}
        formId={id}
        disabled={disabled}
        initialResponses={responses}
        onReadyChange={(formReady) => onUpdate({ formReady })}
        onResponsesChange={(next) => storeForm(questionnaire, next)}
        submitError={formError}
      />
      {/* An open request form shows this itself. */}
      {formError && !referral.formReady && (
        <FieldError>{formError.error}</FieldError>
      )}
    </div>
  );
}
