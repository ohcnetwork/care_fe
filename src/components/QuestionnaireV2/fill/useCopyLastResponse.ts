import {
  CancelledError,
  type QueryClient,
  useQueryClient,
} from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { copyLastKeys } from "@/components/QuestionnaireV2/queryKeys";

import query from "@/Utils/request/query";
import { HTTPError } from "@/Utils/request/types";
import { formatDateTime } from "@/Utils/utils";
import type { QuestionnaireRead } from "@/types/questionnaire/questionnaire";
import { QuestionnaireResponseStatus } from "@/types/questionnaire/questionnaireResponse";
import questionnaireResponseApi from "@/types/questionnaire/questionnaireResponseApi";
import resourceQuestionnaireResponseApi from "@/types/questionnaire/resourceQuestionnaireResponseApi";

import type { FormStore } from "./StoreRegistrar";
import { applyCopiedResponses, copyableResponses } from "./copyLastResponse";
import type { FillFormEntry } from "./formSession";
import type { FillSubject } from "./subject";
import { isPatientBound, subjectResourceId } from "./subject";

/** How long a lookup may take before Copy Last gives up. Editing is locked
 *  while it runs, so a stalled network must not hold the form for longer. */
const COPY_LAST_TIMEOUT_MS = 15_000;

interface LastResponse {
  created_date: string | null;
  /** The questionnaire version it was submitted against. */
  questionnaire?: Pick<QuestionnaireRead, "questions">;
  /** Stored results, untyped: see `copyLastResponse.ts`. */
  responses: unknown;
}

/** Session expiry stays with the global handler (it redirects to sign in);
 *  every other failure is reported here, once, per form. */
const unlessSessionExpired = (response: Response) => response.status !== 401;

/**
 * The latest completed response of a questionnaire (or of any of its
 * revisions — the backend's `questionnaire` filter covers them) for the
 * subject. Patient-bound subjects look across every encounter of the
 * patient. Users who may only read this encounter's responses fall back to
 * this encounter.
 */
async function fetchLastResponse(
  queryClient: QueryClient,
  subject: FillSubject,
  questionnaireId: string,
): Promise<LastResponse | undefined> {
  const filters = {
    questionnaire: questionnaireId,
    status: QuestionnaireResponseStatus.Completed,
    limit: 1,
  };

  if (!isPatientBound(subject)) {
    const queryParams = {
      ...filters,
      subject_type: subject.type,
      subject_id: subjectResourceId(subject),
    };
    const page = await queryClient.query({
      queryKey: copyLastKeys.latest(queryParams),
      queryFn: query(resourceQuestionnaireResponseApi.list, {
        queryParams,
        silent: unlessSessionExpired,
      }),
      staleTime: 0,
    });
    return page.results[0];
  }

  const listForPatient = async (encounter?: string) => {
    const queryParams = { ...filters, encounter };
    const page = await queryClient.query({
      queryKey: copyLastKeys.latest({
        patientId: subject.patientId,
        ...queryParams,
      }),
      queryFn: query(questionnaireResponseApi.list, {
        pathParams: { patientId: subject.patientId },
        queryParams,
        silent: unlessSessionExpired,
      }),
      staleTime: 0,
    });
    return page.results[0];
  };
  try {
    return await listForPatient();
  } catch (error) {
    if (
      subject.type === "encounter" &&
      error instanceof HTTPError &&
      error.status === 403
    ) {
      return await listForPatient(subject.encounterId);
    }
    throw error;
  }
}

interface UseCopyLastResponseArgs {
  forms: FillFormEntry[];
  getStore: (key: string) => FormStore | undefined;
  subject: FillSubject;
}

interface CopyRun {
  cancelled: boolean;
  timedOut: boolean;
}

/**
 * Fills every form of the session with the answers of that questionnaire's
 * last submitted response. Each form reports its own outcome: copied (with
 * the date of the source response), nothing found, nothing copyable, no
 * permission, or failed. `cancel` abandons a lookup in flight without a
 * word (the session is being left); unmounting cancels too.
 */
export function useCopyLastResponse({
  forms,
  getStore,
  subject,
}: UseCopyLastResponseArgs) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [isCopying, setIsCopying] = useState(false);
  const runRef = useRef<CopyRun | null>(null);

  const abortLookups = useCallback(
    () =>
      queryClient.cancelQueries(
        { queryKey: copyLastKeys.all },
        { silent: true },
      ),
    [queryClient],
  );

  const cancel = useCallback(() => {
    const run = runRef.current;
    if (!run) return;
    run.cancelled = true;
    void abortLookups();
  }, [abortLookups]);

  useEffect(() => cancel, [cancel]);

  const reportFailure = useCallback(
    (title: string, error: unknown, run: CopyRun) => {
      if (error instanceof CancelledError) {
        if (run.timedOut) toast.error(t("copy_last_failed", { title }));
        return;
      }
      if (error instanceof HTTPError && error.status === 403) {
        toast.error(t("copy_last_forbidden", { title }));
        return;
      }
      // A network error, or an expired session, was already reported by
      // the global handler.
      if (!(error instanceof HTTPError) || error.status === 401) return;
      toast.error(t("copy_last_failed", { title }));
    },
    [t],
  );

  const copyLast = useCallback(async () => {
    if (runRef.current) return;
    const run: CopyRun = { cancelled: false, timedOut: false };
    runRef.current = run;
    setIsCopying(true);
    const timer = setTimeout(() => {
      run.timedOut = true;
      void abortLookups();
    }, COPY_LAST_TIMEOUT_MS);

    try {
      const outcomes = await Promise.allSettled(
        forms.map((form) =>
          fetchLastResponse(queryClient, subject, form.questionnaire.id),
        ),
      );
      if (run.cancelled) return;

      forms.forEach((form, index) => {
        const title = form.questionnaire.title;
        const outcome = outcomes[index];
        // The form may have been removed while the request was in flight.
        const store = getStore(form.key);
        if (!store) return;
        if (outcome.status === "rejected") {
          reportFailure(title, outcome.reason, run);
          return;
        }
        const last = outcome.value;
        if (!last) {
          toast.info(t("copy_last_no_previous_form", { title }));
          return;
        }
        try {
          const { responses, answered, skipped } = copyableResponses(
            form.questionnaire.questions,
            last.responses,
            last.questionnaire?.questions,
          );
          if (answered === 0) {
            toast.info(t("copy_last_nothing_to_copy", { title }));
            return;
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
        } catch {
          toast.error(t("copy_last_failed", { title }));
        }
      });
    } finally {
      clearTimeout(timer);
      runRef.current = null;
      setIsCopying(false);
    }
  }, [abortLookups, forms, getStore, queryClient, reportFailure, subject, t]);

  return { copyLast, isCopying, cancel };
}
