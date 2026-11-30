import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { callApi } from "@/Utils/request/query";
import { HTTPError } from "@/Utils/request/types";
import { formatDateTime } from "@/Utils/utils";
import { QuestionnaireResponseStatus } from "@/types/questionnaire/questionnaireResponse";
import questionnaireResponseApi from "@/types/questionnaire/questionnaireResponseApi";
import resourceQuestionnaireResponseApi from "@/types/questionnaire/resourceQuestionnaireResponseApi";

import type { FormStore } from "./StoreRegistrar";
import { applyCopiedResponses, copyableResponses } from "./copyLastResponse";
import type { FillFormEntry } from "./formSession";
import type { FillSubject } from "./subject";
import { isPatientBound, subjectResourceId } from "./subject";

interface LastResponse {
  created_date: string | null;
  /** Stored results, untyped: see `copyLastResponse.ts`. */
  responses: unknown;
}

/**
 * The latest completed response of a questionnaire (or of any of its
 * revisions — the backend's `questionnaire` filter covers them) for the
 * subject. Patient-bound subjects look across every encounter of the
 * patient. Users who may only read this encounter's responses fall back to
 * this encounter.
 */
async function fetchLastResponse(
  subject: FillSubject,
  questionnaireId: string,
): Promise<LastResponse | undefined> {
  const filters = {
    questionnaire: questionnaireId,
    status: QuestionnaireResponseStatus.Completed,
    limit: 1,
  };

  if (!isPatientBound(subject)) {
    const page = await callApi(resourceQuestionnaireResponseApi.list, {
      queryParams: {
        ...filters,
        subject_type: subject.type,
        subject_id: subjectResourceId(subject),
      },
      silent: true,
    });
    return page.results[0];
  }

  const listForPatient = (encounter?: string) =>
    callApi(questionnaireResponseApi.list, {
      pathParams: { patientId: subject.patientId },
      queryParams: { ...filters, encounter },
      silent: true,
    });
  try {
    return (await listForPatient()).results[0];
  } catch (error) {
    if (
      subject.type === "encounter" &&
      error instanceof HTTPError &&
      error.status === 403
    ) {
      return (await listForPatient(subject.encounterId)).results[0];
    }
    throw error;
  }
}

/**
 * Fills every form of the session with the answers of that questionnaire's
 * last submitted response. Each form reports its own outcome: copied (with
 * the date of the source response), nothing found, or nothing copyable.
 */
export function useCopyLastResponse({
  forms,
  getStore,
  subject,
}: {
  forms: FillFormEntry[];
  getStore: (key: string) => FormStore | undefined;
  subject: FillSubject;
}) {
  const { t } = useTranslation();
  const [isCopying, setIsCopying] = useState(false);

  const copyLast = useCallback(async () => {
    setIsCopying(true);
    try {
      const results = await Promise.all(
        forms.map(async (form) => ({
          form,
          last: await fetchLastResponse(subject, form.questionnaire.id),
        })),
      );
      for (const { form, last } of results) {
        const title = form.questionnaire.title;
        // The form may have been removed while the request was in flight.
        const store = getStore(form.key);
        if (!store) continue;
        if (!last) {
          toast.info(t("copy_last_no_previous_form", { title }));
          continue;
        }
        const { responses, skipped } = copyableResponses(
          form.questionnaire.questions,
          last.responses,
        );
        if (Object.keys(responses).length === 0) {
          toast.info(t("copy_last_nothing_to_copy", { title }));
          continue;
        }
        applyCopiedResponses(store, responses);
        toast.success(
          last.created_date
            ? t("copy_last_copied_from", {
                title,
                date: formatDateTime(last.created_date),
              })
            : t("copy_last_copied", { title }),
          skipped > 0
            ? { description: t("copy_last_skipped", { count: skipped }) }
            : undefined,
        );
      }
    } catch {
      toast.error(t("copy_last_failed"));
    } finally {
      setIsCopying(false);
    }
  }, [forms, getStore, subject, t]);

  return { copyLast, isCopying };
}
