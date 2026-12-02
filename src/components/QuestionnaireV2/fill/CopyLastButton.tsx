import { useStore } from "jotai";
import { Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

import { useFormRenderer } from "@/components/QuestionnaireV2/form/FormContext";
import type { StoredAnswer } from "@/components/QuestionnaireV2/shared/storedAnswers";

import { handleHttpError } from "@/Utils/request/errorHandler";
import { callApi } from "@/Utils/request/query";
import { formatDateTime, formatName } from "@/Utils/utils";
import type { Question } from "@/types/questionnaire/question";
import { QuestionnaireResponseStatus } from "@/types/questionnaire/questionnaireResponse";
import questionnaireResponseApi from "@/types/questionnaire/questionnaireResponseApi";
import resourceQuestionnaireResponseApi from "@/types/questionnaire/resourceQuestionnaireResponseApi";
import type { UserReadMinimal } from "@/types/user/user";

import {
  applyCopiedResponses,
  canCopyLast,
  copyLastResponses,
} from "./copyLast";
import type { FillSubject } from "./subject";
import { isPatientBound, subjectResourceId } from "./subject";

/** The lookup is one indexed row; past this the network is the problem. */
const LOOKUP_TIMEOUT_MS = 10_000;

interface LastResponse {
  created_date: string | null;
  created_by: UserReadMinimal | null;
  encounter?: string | null;
  /** The questionnaire version the response was submitted against. */
  questionnaire?: { questions: Question[] };
  responses: readonly StoredAnswer[];
}

/** The latest completed response to the questionnaire (any revision) for
 *  the subject: for a patient-bound subject, from any of the patient's
 *  encounters. */
async function fetchLastResponse(
  subject: FillSubject,
  questionnaireId: string,
  signal: AbortSignal,
): Promise<LastResponse | undefined> {
  const queryParams = {
    questionnaire: questionnaireId,
    status: QuestionnaireResponseStatus.Completed,
    limit: 1,
  };
  const page = isPatientBound(subject)
    ? await callApi(questionnaireResponseApi.list, {
        pathParams: { patientId: subject.patientId },
        queryParams,
        signal,
      })
    : await callApi(resourceQuestionnaireResponseApi.list, {
        queryParams: {
          ...queryParams,
          subject_type: subject.type,
          subject_id: subjectResourceId(subject),
        },
        signal,
      });
  return page.results[0];
}

/**
 * Fills this form with the answers of its questionnaire's last submitted
 * response. Rendered inside the form's provider, so it writes that form's
 * store. Editing stays open while it looks up; the toast names the source
 * and offers Undo.
 */
export function CopyLastButton({ subject }: { subject: FillSubject }) {
  const { t } = useTranslation();
  const store = useStore();
  const { questionnaire, frozen } = useFormRenderer();
  const [loading, setLoading] = useState(false);
  const lookup = useRef<AbortController | null>(null);

  useEffect(() => () => lookup.current?.abort(), []);

  // A save captures the answers when it starts, and a successful one leaves
  // the page: a copy must not land, or be undone, while the form is frozen.
  const frozenRef = useRef(frozen);
  useEffect(() => {
    frozenRef.current = frozen;
    if (frozen) lookup.current?.abort();
  }, [frozen]);

  if (!canCopyLast(questionnaire.questions)) return null;

  const title = questionnaire.title;

  const copyLast = async () => {
    const controller = new AbortController();
    lookup.current = controller;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, LOOKUP_TIMEOUT_MS);
    setLoading(true);
    try {
      const last = await fetchLastResponse(
        subject,
        questionnaire.id,
        controller.signal,
      );
      if (frozenRef.current) return;
      if (!last) {
        toast.info(t("copy_last_none", { title }));
        return;
      }
      const { responses, copied, skipped } = copyLastResponses(
        questionnaire.questions,
        last.responses,
        last.questionnaire?.questions,
      );
      if (!copied) {
        toast.info(t("copy_last_nothing_to_copy", { title }));
        return;
      }
      const undo = applyCopiedResponses(store, responses);
      const author = last.created_by && formatName(last.created_by);
      const earlierEncounter =
        subject.type === "encounter" &&
        !!last.encounter &&
        last.encounter !== subject.encounterId;
      toast.success(
        last.created_date
          ? t("copy_last_copied_from", {
              title,
              date: formatDateTime(last.created_date),
            })
          : t("copy_last_copied", { title }),
        {
          description: [
            author &&
              t(
                earlierEncounter
                  ? "copy_last_source_earlier_encounter"
                  : "copy_last_source",
                { name: author },
              ),
            skipped > 0 && t("copy_last_skipped", { count: skipped }),
          ]
            .filter(Boolean)
            .join(" "),
          action: {
            label: t("undo"),
            onClick: () => {
              if (!frozenRef.current) undo();
            },
          },
          duration: 10_000,
        },
      );
    } catch (error) {
      // Leaving the form, or saving it, aborts the lookup without a word.
      if (timedOut) toast.error(t("copy_last_failed", { title }));
      else if (!controller.signal.aborted) handleHttpError(error as Error);
    } finally {
      clearTimeout(timer);
      if (lookup.current === controller) lookup.current = null;
      setLoading(false);
    }
  };

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      aria-label={t("copy_last_form", { title })}
      disabled={frozen || loading}
      onClick={copyLast}
    >
      {loading ? (
        <Spinner className="size-4 animate-spin" />
      ) : (
        <Copy className="size-4" />
      )}
      {t("copy_last")}
    </Button>
  );
}
