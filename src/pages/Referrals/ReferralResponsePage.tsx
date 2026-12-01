import { useQuery } from "@tanstack/react-query";
import { AlertCircle, ArrowLeft, LockKeyhole } from "lucide-react";
import { useTranslation } from "react-i18next";

import Page from "@/components/Common/Page";
import { FillShell } from "@/components/QuestionnaireV2/fill/FillShell";
import { getReferralDetailUrl } from "@/components/Referral/referralNavigation";
import { ReferralResponseEditor } from "@/components/Referral/ReferralResponseEditor";
import { useReferralPermissions } from "@/components/Referral/useReferralPermissions";
import { useReferralReceivingEncounter } from "@/components/Referral/useReferralReceivingEncounter";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { HrefLink } from "@/lib/router/HrefLink";
import { navigate } from "@/lib/router/navigate";
import { useQueryParams } from "@/lib/router/queryParams";
import { referralContextSearch } from "@/lib/router/search/referral";
import referralApi from "@/types/emr/referral/referralApi";
import query from "@/Utils/request/query";
import { HTTPError } from "@/Utils/request/types";

export function ReferralResponsePage({ referralId }: { referralId: string }) {
  const { t } = useTranslation();
  const [
    {
      sourceUrl,
      referralAppointmentId,
      referralEncounterId,
      referralFacilityId,
    },
  ] = useQueryParams(referralContextSearch);
  const hasVisitContext = [
    referralAppointmentId,
    referralEncounterId,
    referralFacilityId,
  ].some((value) => value !== undefined);
  const visit = useReferralReceivingEncounter({
    referralId,
    appointmentId: referralAppointmentId,
    encounterId: referralEncounterId,
    facilityId: referralFacilityId,
  });
  const receivingEncounter = visit.encounter ?? visit.previousEncounter;
  const visitReady = !hasVisitContext || !!receivingEncounter;
  const visitFailed = hasVisitContext && !visit.isLoading && !visitReady;
  const detailUrl = getReferralDetailUrl(
    referralId,
    typeof sourceUrl === "string" ? sourceUrl : undefined,
    {
      appointmentId: referralAppointmentId,
      encounterId: referralEncounterId,
      facilityId: referralFacilityId,
    },
  );
  const { data, error, isLoading, isFetching, refetch } = useQuery({
    queryKey: ["referrals", "detail", referralId],
    queryFn: query(referralApi.get, {
      pathParams: { referralId },
      silent: true,
    }),
    retry: false,
  });
  const isDenied =
    error instanceof HTTPError && [401, 403].includes(error.status);
  const isNotFound = error instanceof HTTPError && error.status === 404;
  const canShowCached = !!data && !isDenied && !isNotFound;
  const { canWrite, isLoading: permissionsLoading } = useReferralPermissions(
    canShowCached ? data : undefined,
  );
  const readOnly = canShowCached && !permissionsLoading && !canWrite;
  // Replaces the response page, so going back does not reopen it.
  const close = () => navigate({ href: detailUrl, replace: true });

  return (
    <Page title={t("referral_respond")} hideTitleOnPage>
      {data && canShowCached && canWrite && visitReady ? (
        <ReferralResponseEditor
          key={data.id}
          page
          responseOnly
          referral={data}
          receivingEncounter={receivingEncounter}
          contextUnavailable={hasVisitContext && !!visit.error}
          contextWarning={
            visit.previousEncounter && visit.error ? (
              <div
                role="alert"
                className="mb-5 space-y-3 rounded-lg border border-border bg-muted p-3 text-sm"
              >
                <p>{t("referral_receiving_visit_refresh_failed")}</p>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={visit.isFetching}
                  onClick={() => void visit.refetch()}
                >
                  {t("retry")}
                </Button>
              </div>
            ) : undefined
          }
          onClose={close}
        />
      ) : (
        <FillShell
          onClose={close}
          tabs={
            <div className="py-1.5 text-sm font-medium text-gray-900">
              {t("referral_respond")}
            </div>
          }
        >
          {isLoading || permissionsLoading || visit.isLoading ? (
            <div
              role="status"
              aria-label={t("loading")}
              className="mx-auto w-full max-w-5xl space-y-5 px-4 py-6 md:px-8"
            >
              <Skeleton className="h-12 w-2/3 bg-muted" />
              <Skeleton className="h-24 w-full bg-muted" />
              <Skeleton className="h-80 w-full bg-muted" />
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 overflow-y-auto bg-white px-4 py-6">
              <Empty role="alert" className="m-auto max-w-xl p-4 sm:p-8">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    {readOnly || isDenied ? <LockKeyhole /> : <AlertCircle />}
                  </EmptyMedia>
                  <EmptyTitle>
                    {t(
                      readOnly
                        ? "read_only"
                        : isDenied
                          ? "referral_detail_access_denied"
                          : isNotFound
                            ? "referral_not_found"
                            : "referral_load_failed",
                    )}
                  </EmptyTitle>
                  <EmptyDescription>
                    {t(
                      visitFailed
                        ? "referral_encounter_context_unavailable"
                        : readOnly
                          ? "referral_response_readonly"
                          : isDenied
                            ? "referral_detail_access_denied_description"
                            : isNotFound
                              ? "referral_not_found_description"
                              : "referral_load_failed_description",
                    )}
                  </EmptyDescription>
                </EmptyHeader>
                <EmptyContent className="flex-row flex-wrap justify-center">
                  <Button variant="outline" asChild>
                    <HrefLink href={detailUrl} replace>
                      <ArrowLeft aria-hidden="true" className="size-4" />
                      {t("referral_return_to_referral")}
                    </HrefLink>
                  </Button>
                  {!isDenied && !isNotFound && (
                    <Button
                      variant="outline"
                      disabled={isFetching || visit.isLoading}
                      onClick={() => {
                        void refetch();
                        if (hasVisitContext) void visit.refetch();
                      }}
                    >
                      {t("retry")}
                    </Button>
                  )}
                </EmptyContent>
              </Empty>
            </div>
          )}
        </FillShell>
      )}
    </Page>
  );
}
