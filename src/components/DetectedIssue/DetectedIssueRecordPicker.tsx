import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from "@/components/ui/item";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";

import {
  loadReferralCandidates,
  REFERRAL_CANDIDATE_PAGE_SIZE,
} from "@/components/Referral/referralResourceCandidates";

import {
  DETECTED_ISSUE_LINKABLE_RESOURCE_TYPES,
  DetectedIssueLinkableResourceType,
  DetectedIssueResourceCreate,
} from "@/types/emr/detectedIssue/detectedIssue";

/** A record chosen in the picker, with the text that names it in the form. */
export interface DetectedIssuePickedRecord extends Pick<
  DetectedIssueResourceCreate,
  "resource_type" | "resource_id"
> {
  title: string;
  detail?: string;
}

// Only these lists can be narrowed to one encounter by the server.
const ENCOUNTER_SCOPED_TYPES: readonly DetectedIssueLinkableResourceType[] = [
  "medication_request",
  "condition",
  "diagnostic_report",
  "questionnaire_response",
];

interface DetectedIssueRecordPickerProps {
  patientId: string;
  encounterId: string;
  /** The encounter's facility: service requests are listed per facility. */
  facilityId: string;
  /** Records the issue already links; they cannot be picked again. */
  linked: readonly Pick<
    DetectedIssueResourceCreate,
    "resource_type" | "resource_id"
  >[];
  onPick: (record: DetectedIssuePickedRecord) => void;
  onClose: () => void;
}

/** Choose one of the patient's clinical records to link to a detected issue. */
export function DetectedIssueRecordPicker({
  patientId,
  encounterId,
  facilityId,
  linked,
  onPick,
  onClose,
}: DetectedIssueRecordPickerProps) {
  const { t } = useTranslation();
  const [resourceType, setResourceType] =
    useState<DetectedIssueLinkableResourceType>(
      DETECTED_ISSUE_LINKABLE_RESOURCE_TYPES[0],
    );
  const [scope, setScope] = useState<"encounter" | "patient">("encounter");
  const [offset, setOffset] = useState(0);
  const encounterScoped = ENCOUNTER_SCOPED_TYPES.includes(resourceType);
  // The service request list needs an encounter even for patient-wide results.
  const scopedEncounterId =
    resourceType === "service_request" ||
    (encounterScoped && scope === "encounter")
      ? encounterId
      : undefined;

  const candidates = useQuery({
    queryKey: [
      "detected-issues",
      patientId,
      "candidates",
      resourceType,
      scopedEncounterId,
      facilityId,
      offset,
    ],
    queryFn: ({ signal }) =>
      loadReferralCandidates({
        resourceType,
        patientId,
        encounterId: scopedEncounterId,
        facilityId,
        offset,
        signal,
      }),
    retry: false,
  });
  const linkedIds = new Set(
    linked
      .filter((record) => record.resource_type === resourceType)
      .map((record) => record.resource_id),
  );
  const typeLabel = t(`referral_resource_${resourceType}`);
  const count = candidates.data?.count ?? 0;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t("detected_issue_link_record")}</DialogTitle>
          <DialogDescription>
            {t("detected_issue_link_record_description")}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel>{t("referral_record_type")}</FieldLabel>
            <Select
              value={resourceType}
              onValueChange={(value: DetectedIssueLinkableResourceType) => {
                setResourceType(value);
                setOffset(0);
              }}
            >
              <SelectTrigger aria-label={t("referral_record_type")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DETECTED_ISSUE_LINKABLE_RESOURCE_TYPES.map((type) => (
                  <SelectItem key={type} value={type}>
                    {t(`referral_resource_${type}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {encounterScoped && (
            <Field>
              <FieldLabel>{t("referral_record_scope")}</FieldLabel>
              <Select
                value={scope}
                onValueChange={(value: "encounter" | "patient") => {
                  setScope(value);
                  setOffset(0);
                }}
              >
                <SelectTrigger aria-label={t("referral_record_scope")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="encounter">
                    {t("detected_issue_records_this_encounter")}
                  </SelectItem>
                  <SelectItem value="patient">
                    {t("referral_all_patient_records")}
                  </SelectItem>
                </SelectContent>
              </Select>
            </Field>
          )}
        </div>
        <div className="space-y-2" aria-busy={candidates.isFetching}>
          {candidates.isLoading ? (
            <p role="status" className="flex items-center gap-2 py-6 text-sm">
              <Spinner className="size-4 animate-spin" />
              {t("loading")}
            </p>
          ) : candidates.isError ? (
            <div role="alert" className="space-y-2 py-4">
              <p className="text-sm text-muted-foreground">
                {t("referral_records_load_error")}
              </p>
              <Button
                variant="outline"
                onClick={() => void candidates.refetch()}
              >
                {t("retry")}
              </Button>
            </div>
          ) : !candidates.data?.results.length ? (
            <p className="py-6 text-sm text-muted-foreground">
              {t("detected_issue_no_records_to_link")}
            </p>
          ) : (
            candidates.data.results.map((candidate) => {
              const isLinked = linkedIds.has(candidate.id);
              const title = candidate.title || typeLabel;
              return (
                <Item key={candidate.id} variant="outline" size="sm">
                  <ItemContent>
                    <ItemTitle className="break-words">{title}</ItemTitle>
                    {candidate.detail && (
                      <ItemDescription className="break-words">
                        {candidate.detail}
                      </ItemDescription>
                    )}
                  </ItemContent>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={isLinked}
                    aria-label={t("detected_issue_link_named_record", {
                      name: title,
                    })}
                    onClick={() =>
                      onPick({
                        resource_type: resourceType,
                        resource_id: candidate.id,
                        title,
                        detail: candidate.detail,
                      })
                    }
                  >
                    {isLinked
                      ? t("detected_issue_record_linked")
                      : t("detected_issue_link")}
                  </Button>
                </Item>
              );
            })
          )}
        </div>
        {count > REFERRAL_CANDIDATE_PAGE_SIZE && (
          <div className="flex justify-between gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={offset === 0 || candidates.isFetching}
              onClick={() =>
                setOffset(Math.max(0, offset - REFERRAL_CANDIDATE_PAGE_SIZE))
              }
            >
              {t("previous")}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={
                offset + REFERRAL_CANDIDATE_PAGE_SIZE >= count ||
                candidates.isFetching
              }
              onClick={() => setOffset(offset + REFERRAL_CANDIDATE_PAGE_SIZE)}
            >
              {t("next")}
            </Button>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t("close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
