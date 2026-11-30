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
import {
  type ApiCallOptions,
  type ApiRoute,
  HTTPError,
  type PaginatedResponse,
} from "@/Utils/request/types";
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

/** The first row of a response list, fetched fresh. Nothing reads it again,
 *  so it is not kept in the cache. */
async function fetchLatest<
  Route extends ApiRoute<PaginatedResponse<LastResponse>, unknown>,
>(
  queryClient: QueryClient,
  route: Route,
  options: Pick<ApiCallOptions<Route>, "pathParams" | "queryParams">,
): Promise<LastResponse | undefined> {
  const page = await queryClient.query({
    queryKey: copyLastKeys.latest({
      ...options.pathParams,
      ...options.queryParams,
    }),
    queryFn: query(route, { ...options, silent: unlessSessionExpired }),
    staleTime: 0,
    gcTime: 0,
  });
  return page.results[0];
}

/**
 * The latest completed response of a questionnaire (or of any of its
 * revisions — the backend's `questionnaire` filter covers them) for the
 * subject. Patient-bound subjects look across every encounter of the
 * patient. Users who may only read this encounter's responses fall back to
 * this encounter; `patientWideDenied` remembers that for later clicks.
 */
async function fetchLastResponse(
  queryClient: QueryClient,
  subject: FillSubject,
  questionnaireId: string,
  patientWideDenied: { current: boolean },
): Promise<LastResponse | undefined> {
  const filters = {
    questionnaire: questionnaireId,
    status: QuestionnaireResponseStatus.Completed,
    limit: 1,
  };

  if (!isPatientBound(subject)) {
    return fetchLatest(queryClient, resourceQuestionnaireResponseApi.list, {
      queryParams: {
        ...filters,
        subject_type: subject.type,
        subject_id: subjectResourceId(subject),
      },
    });
  }

  const forPatient = (encounter?: string) =>
    fetchLatest(queryClient, questionnaireResponseApi.list, {
      pathParams: { patientId: subject.patientId },
      queryParams: { ...filters, encounter },
    });
  const encounterId =
    subject.type === "encounter" ? subject.encounterId : undefined;
  if (encounterId && patientWideDenied.current) return forPatient(encounterId);
  try {
    return await forPatient();
  } catch (error) {
    if (encounterId && error instanceof HTTPError && error.status === 403) {
      patientWideDenied.current = true;
      return forPatient(encounterId);
    }
    throw error;
  }
}

/** What to tell the clinician about a failed lookup, if anything. */
function lookupFailureMessage(
  error: unknown,
  timedOut: boolean,
): "copy_last_failed" | "copy_last_forbidden" | undefined {
  // Only a timeout is reported: any other cancel (the query cache being
  // cleared) stays silent.
  if (error instanceof CancelledError) {
    return timedOut ? "copy_last_failed" : undefined;
  }
  // A network error, or an expired session, was already reported by the
  // global handler.
  if (!(error instanceof HTTPError) || error.status === 401) return undefined;
  return error.status === 403 ? "copy_last_forbidden" : "copy_last_failed";
}

interface UseCopyLastResponseArgs {
  getStore: (key: string) => FormStore | undefined;
  subject: FillSubject;
}

interface CopyRun {
  cancelled: boolean;
  timedOut: boolean;
}

/**
 * Fills one form of the session with the answers of its questionnaire's
 * last submitted response, and reports the outcome: copied (with the date
 * of the source response), nothing found, nothing copyable, no permission,
 * or failed. One copy runs at a time. `cancel` abandons a lookup in flight
 * without a word (the session is being left); unmounting cancels too.
 */
export function useCopyLastResponse({
  getStore,
  subject,
}: UseCopyLastResponseArgs) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  /** The key of the form being copied into, while its lookup runs. */
  const [copyingKey, setCopyingKey] = useState<string>();
  const runRef = useRef<CopyRun | null>(null);
  const patientWideDenied = useRef(false);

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

  const copyLast = useCallback(
    async (form: FillFormEntry) => {
      if (runRef.current) return;
      const run: CopyRun = { cancelled: false, timedOut: false };
      runRef.current = run;
      setCopyingKey(form.key);
      const timer = setTimeout(() => {
        run.timedOut = true;
        void abortLookups();
      }, COPY_LAST_TIMEOUT_MS);
      const title = form.questionnaire.title;

      try {
        // `null`: the lookup failed (and was reported); `undefined`: there
        // is no previous form.
        const last = await fetchLastResponse(
          queryClient,
          subject,
          form.questionnaire.id,
          patientWideDenied,
        ).catch((error: unknown) => {
          const message = run.cancelled
            ? undefined
            : lookupFailureMessage(error, run.timedOut);
          if (message) toast.error(t(message, { title }));
          return null;
        });
        // The form may have been removed while the request was in flight.
        const store = getStore(form.key);
        if (last === null || run.cancelled || !store) return;
        if (!last) {
          toast.info(t("copy_last_no_previous_form", { title }));
          return;
        }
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
        // Malformed data in the stored response.
        toast.error(t("copy_last_failed", { title }));
      } finally {
        clearTimeout(timer);
        runRef.current = null;
        setCopyingKey(undefined);
      }
    },
    [abortLookups, getStore, queryClient, subject, t],
  );

  return { copyLast, copyingKey, cancel };
}
