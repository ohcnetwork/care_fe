import { Spinner } from "@/components/ui/spinner";
import { useQueries, useQueryClient } from "@tanstack/react-query";
import { useAtomValue, useStore } from "jotai";
import { AlertCircle } from "lucide-react";
import {
  ReactNode,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field";
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemMedia,
} from "@/components/ui/item";
import { Muted } from "@/components/ui/typography";

import { mergeDraftResponses } from "@/components/QuestionnaireV2/fill/draft/draftMerge";
import { sessionEditSignature } from "@/components/QuestionnaireV2/fill/draft/fillDraftStore";
import { DroppedAnswersList } from "@/components/QuestionnaireV2/fill/DroppedAnswersList";
import { QuestionnaireFormCanvas } from "@/components/QuestionnaireV2/form/FormCanvas";
import {
  QuestionnaireFormProvider,
  errorsAtom,
  responsesAtom,
  structuredRenderFailedAtom,
  useFormRenderer,
  useHiddenQuestionIds,
} from "@/components/QuestionnaireV2/form/FormContext";
import { usePendingAnswer } from "@/components/QuestionnaireV2/form/pendingAnswers";
import { collectQuestionErrors } from "@/components/QuestionnaireV2/form/validation";
import { ReferralQuestionnaireResult } from "@/types/emr/referral/referral";
import { QuestionValidationError } from "@/types/questionnaire/batch";
import { QuestionnaireResponse } from "@/types/questionnaire/form";
import { QuestionnaireRead } from "@/types/questionnaire/questionnaire";
import valueSetApi from "@/types/valueSet/valueSetApi";
import query from "@/Utils/request/query";

import {
  hasUnsupportedReferralQuestions,
  pinReferralValueSets,
  referralValueSetSlugs,
  serializeReferralResponses,
} from "./referralQuestionnaireUtils";

interface ReferralQuestionnaireFormProps {
  questionnaire: QuestionnaireRead;
  patientId: string;
  encounterId?: string;
  facilityId?: string;
  formId: string;
  disabled?: boolean;
  hideHeader?: boolean;
  children?: ReactNode;
  initialResponses?: Record<string, QuestionnaireResponse>;
  /** Omitted when the form is part of another one, which sends it. */
  onSubmit?: (results: ReferralQuestionnaireResult[]) => void;
  onResponsesChange?: (
    responses: Record<string, QuestionnaireResponse>,
  ) => void;
  /** Shown on the form. A new one marks the unanswered questions again. */
  submitError?: QuestionValidationError;
  onReadyChange?: (ready: boolean) => void;
  onDirtyChange?: (dirty: boolean) => void;
}

export function ReferralQuestionnaireForm({
  questionnaire,
  patientId,
  encounterId,
  facilityId,
  initialResponses,
  onReadyChange,
  ...props
}: ReferralQuestionnaireFormProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const unsupported = hasUnsupportedReferralQuestions(questionnaire.questions);
  const slugs = useMemo(
    () => referralValueSetSlugs(questionnaire.questions),
    [questionnaire.questions],
  );
  const resolution = useQueries({
    queries: slugs.map((slug) => ({
      queryKey: ["referral-valuesets", "instance", slug],
      // Referral validation resolves slug references only at instance level.
      // Omitting facility prevents the origin URL's local override/preference
      // from offering codes that the referral endpoint would reject.
      queryFn: query(valueSetApi.expandSlug, {
        body: { slug, search: "", count: 1 },
        silent: true,
      }),
      enabled: !unsupported,
      staleTime: 5 * 60 * 1000,
    })),
    combine: (results) => ({
      ids: results.map((result) => result.data?.valueset?.id ?? ""),
      isPending: results.some((result) => result.isPending),
      isFetching: results.some((result) => result.isFetching),
      hasError: results.some(
        (result) => !result.isPending && !result.data?.valueset?.id,
      ),
    }),
  });
  const pending = !unsupported && resolution.isPending;
  const ready = !unsupported && !pending && !resolution.hasError;
  usePendingAnswer(pending);
  const rendererQuestionnaire = useMemo(
    () =>
      slugs.length
        ? {
            ...questionnaire,
            questions: pinReferralValueSets(
              questionnaire.questions,
              new Map(
                slugs.map((slug, index) => [slug, resolution.ids[index]]),
              ),
            ),
          }
        : questionnaire,
    [questionnaire, slugs, resolution.ids],
  );

  const reportReady = useEffectEvent((value: boolean) =>
    onReadyChange?.(value),
  );
  useEffect(() => {
    if (pending) return;
    reportReady(ready);
    return () => reportReady(false);
  }, [pending, ready]);

  const [restored] = useState(() =>
    mergeDraftResponses(questionnaire.questions, initialResponses ?? {}),
  );
  const subject = useMemo(
    () => ({ patientId, encounterId, facilityId }),
    [patientId, encounterId, facilityId],
  );

  if (!ready) {
    return (
      <div className="space-y-6">
        {props.children}
        {unsupported ? (
          <Item variant="muted" role="alert" size="sm">
            <ItemMedia variant="icon">
              <AlertCircle />
            </ItemMedia>
            <ItemDescription>{t("referral_form_unsupported")}</ItemDescription>
          </Item>
        ) : resolution.hasError ? (
          <Item variant="outline" size="sm" className="border-destructive/30">
            <ItemContent className="items-start gap-3">
              <FieldError>{t("referral_form_choices_unavailable")}</FieldError>
              <Muted>
                {t("referral_form_choices_unavailable_description")}
              </Muted>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={resolution.isFetching}
                onClick={() =>
                  Promise.all(
                    slugs.map((slug) =>
                      queryClient.refetchQueries({
                        queryKey: ["referral-valuesets", "instance", slug],
                        exact: true,
                      }),
                    ),
                  )
                }
              >
                {resolution.isFetching && (
                  <Spinner className="size-4 animate-spin" />
                )}
                {t("try_again")}
              </Button>
            </ItemContent>
          </Item>
        ) : (
          <div
            className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground"
            role="status"
          >
            <Spinner className="size-4 animate-spin" />
            {t("referral_loading_form_choices")}
          </div>
        )}
      </div>
    );
  }

  return (
    <QuestionnaireFormProvider
      questionnaire={rendererQuestionnaire}
      mode="fill"
      subject={subject}
      frozen={props.disabled}
      initialResponses={restored.responses}
    >
      {restored.dropped.length > 0 && (
        <Alert>
          <AlertDescription>
            <DroppedAnswersList dropped={restored.dropped} />
          </AlertDescription>
        </Alert>
      )}
      <ReferralFormBody {...props} />
    </QuestionnaireFormProvider>
  );
}

type ReferralFormBodyProps = Pick<
  ReferralQuestionnaireFormProps,
  | "formId"
  | "disabled"
  | "hideHeader"
  | "children"
  | "onSubmit"
  | "onResponsesChange"
  | "submitError"
  | "onDirtyChange"
>;

function ReferralFormBody({
  formId,
  disabled,
  hideHeader,
  children,
  onSubmit,
  onResponsesChange,
  submitError,
  onDirtyChange,
}: ReferralFormBodyProps) {
  const { t } = useTranslation();
  const { questionnaire, subject } = useFormRenderer();
  const store = useStore();
  const hiddenIds = useHiddenQuestionIds();
  // An error stays recorded after its question is hidden.
  const hasErrors = useAtomValue(errorsAtom).some(
    (error) => !hiddenIds.has(error.question_id),
  );
  const formRef = useRef<HTMLFormElement>(null);
  const initialSignature = useRef<string | null>(null);
  const unsupported = hasUnsupportedReferralQuestions(questionnaire.questions);

  useEffect(() => {
    if (!onDirtyChange) return;
    const signature = () =>
      sessionEditSignature([
        { questionnaire, responses: store.get(responsesAtom) },
      ]);
    initialSignature.current ??= signature();
    const reportDirty = () =>
      onDirtyChange(signature() !== initialSignature.current);
    reportDirty();
    return store.sub(responsesAtom, reportDirty);
  }, [onDirtyChange, questionnaire, store]);

  const reportResponses = useEffectEvent(() =>
    onResponsesChange?.(store.get(responsesAtom)),
  );
  useEffect(() => {
    // Preselected options are answers too, so report before any edit.
    reportResponses();
    return store.sub(responsesAtom, () => reportResponses());
  }, [store]);

  const markErrors = () => {
    const validationErrors = collectQuestionErrors(
      questionnaire.questions,
      store.get(responsesAtom),
      t,
      {
        questionnaire,
        subject,
        renderFailed: store.get(structuredRenderFailedAtom),
      },
    );
    store.set(errorsAtom, validationErrors);
    return validationErrors;
  };
  const markSubmitErrors = useEffectEvent(markErrors);
  // Before paint, so the outer form can scroll to the first marked question.
  useLayoutEffect(() => {
    if (submitError) markSubmitErrors();
  }, [submitError]);

  const handleSubmit = (event: React.SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (disabled || unsupported || !onSubmit) return;
    const responses = store.get(responsesAtom);
    const validationErrors = markErrors();
    if (validationErrors.length > 0) {
      const first = validationErrors[0];
      requestAnimationFrame(() => {
        const block = Array.from(
          formRef.current?.querySelectorAll<HTMLElement>(
            "[data-question-id]",
          ) ?? [],
        ).find(
          (element) =>
            element.dataset.questionId === first.question_id &&
            (!first.response_path?.length ||
              element.dataset.responsePath ===
                JSON.stringify(first.response_path)),
        );
        block?.scrollIntoView({ block: "center" });
        const input = block?.querySelector<HTMLElement>(
          "input, textarea, button, [tabindex]",
        );
        input?.focus({ preventScroll: true });
      });
      return;
    }
    onSubmit(serializeReferralResponses(questionnaire.questions, responses));
  };

  return (
    <form
      ref={formRef}
      id={formId}
      onSubmit={handleSubmit}
      className="space-y-6"
    >
      {children}
      {unsupported ? (
        <Item variant="muted" role="alert" size="sm">
          <ItemMedia variant="icon">
            <AlertCircle />
          </ItemMedia>
          <ItemDescription>{t("referral_form_unsupported")}</ItemDescription>
        </Item>
      ) : (
        <div className="space-y-4 border-t border-border pt-5">
          {(submitError || hasErrors) && (
            <FieldError>
              {submitError?.error ?? t("referral_check_required_answers")}
            </FieldError>
          )}
          <QuestionnaireFormCanvas
            className="max-w-none"
            hideHeader={hideHeader}
          />
        </div>
      )}
    </form>
  );
}
