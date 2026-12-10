import { ExternalLink, File, X } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { navigate } from "@/lib/router/navigate";
import { cn } from "@/lib/utils";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";

import { Avatar } from "@/components/Common/Avatar";
import { NotCodedBadge } from "@/components/Common/NotCodedBadge";
import RelativeDateTooltip from "@/components/Common/RelativeDateTooltip";
import ClinicalInformationRow, {
  BadgeButtonDropdownTrigger,
} from "@/components/Patient/Common/ClinicalInformationRow";
import {
  ClinicalSummaryGrid,
  hasOnset,
  OnsetMeta,
  SeverityMeta,
} from "@/components/Patient/Common/ClinicalSummaryGrid";

import { formatName } from "@/Utils/utils";
import { useCurrentFacilitySilently } from "@/pages/Facility/utils/useCurrentFacility";
import { isCodePresent, isOtherCode } from "@/types/base/code/code";
import {
  Symptom,
  SYMPTOM_CLINICAL_STATUS_COLORS,
  SYMPTOM_SEVERITY_COLORS,
  SYMPTOM_VERIFICATION_STATUS_COLORS,
  SymptomClinicalStatus,
} from "@/types/emr/symptom/symptom";

const ACTIVE_SYMPTOM_CLINICAL_STATUS: SymptomClinicalStatus[] = [
  "active",
  "recurrence",
  "relapse",
];

const SymptomCard = ({
  symptom,
  onViewEncounter,
}: {
  symptom: Symptom;
  onViewEncounter?: () => void;
}) => {
  const [showNote, setShowNote] = useState(false);
  const { t } = useTranslation();
  return (
    <div className="border shadow rounded-md p-2 bg-white">
      <div className="flex justify-between items-center flex-wrap gap-3">
        <div className="flex-1 font-semibold text-gray-900 break-words">
          {symptom.code.display}
          <NotCodedBadge code={symptom.code} className="ml-2" />
        </div>

        <div className="flex items-center gap-2">
          <Badge
            variant={SYMPTOM_CLINICAL_STATUS_COLORS[symptom.clinical_status]}
          >
            {t(symptom.clinical_status)}
          </Badge>
          <DropdownMenu>
            <BadgeButtonDropdownTrigger note={symptom.note} />
            <DropdownMenuContent className="mx-1 w-28 text-xs p-1" align="end">
              {symptom.note && (
                <DropdownMenuItem
                  onClick={() => setShowNote(!showNote)}
                  className="flex items-center gap-1.5 px-2 py-1.5 font-medium text-xs"
                >
                  <File className="size-3.5" />
                  <span>{showNote ? t("hide_note") : t("see_note")}</span>
                </DropdownMenuItem>
              )}

              {!!onViewEncounter && (
                <DropdownMenuItem
                  onClick={onViewEncounter}
                  className="flex items-center gap-1.5 px-2 py-1.5 font-medium text-xs"
                >
                  <ExternalLink className="size-3.5" />
                  <span>{t("go_to_encounter")}</span>
                </DropdownMenuItem>
              )}

              {(!!onViewEncounter || symptom.note) && (
                <div className="my-1 border-t border-dashed border-gray-300" />
              )}

              <div className="p-1 text-xs">
                <div className="text-gray-500">{t("reported_by")}:</div>
                <div className="mt-1 flex items-center gap-1.5">
                  <Avatar
                    name={formatName(symptom.created_by, true)}
                    className="size-5"
                    imageUrl={symptom.created_by.profile_picture_url}
                  />
                  <span className="font-medium text-gray-900 truncate">
                    {formatName(symptom.created_by)}
                  </span>
                </div>
              </div>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      <div className={"mt-4 flex flex-wrap gap-5"}>
        {isCodePresent(symptom.body_site) && (
          <div>
            <div className="text-sm text-gray-600 mb-1">{t("body_site")}</div>
            <div className="text-sm text-gray-900">
              {symptom.body_site.display}
            </div>
          </div>
        )}
        <div>
          <div className="text-sm text-gray-600 mb-1">{t("verification")}</div>
          <Badge
            variant={
              SYMPTOM_VERIFICATION_STATUS_COLORS[symptom.verification_status]
            }
          >
            {t(symptom.verification_status)}
          </Badge>
        </div>
        <div>
          <div className="text-sm text-gray-600 mb-1">{t("severity")}</div>
          <Badge variant={SYMPTOM_SEVERITY_COLORS[symptom.severity]}>
            {t(symptom.severity)}
          </Badge>
        </div>
        <div>
          <div className="text-sm text-gray-600 mb-1">{t("onset")}</div>
          {symptom.onset?.onset_datetime ? (
            <RelativeDateTooltip
              date={symptom.onset.onset_datetime}
              className="font-normal"
            />
          ) : (
            "-"
          )}
        </div>
      </div>
      {showNote && symptom.note && (
        <div className="col-span-full relative border border-gray-200 p-2 pt-4 bg-gray-50 rounded mt-2 rounded-t-none">
          <div className="text-sm font-semibold text-gray-800">
            {t("note")}
            {":"}
          </div>

          <Button
            variant="link"
            className="absolute top-0 right-2 flex items-center gap-1 p-0 text-sm"
            onClick={() => setShowNote(false)}
          >
            <X />
            {t("hide_note")}
          </Button>

          <p className="text-sm text-gray-700 whitespace-pre-wrap pr-8 max-w-full break-words mt-2">
            {symptom.note}
          </p>
        </div>
      )}
    </div>
  );
};

export const SymptomTable = ({
  symptoms,
  patientId,
  showViewEncounter = true,
  compact = false,
}: {
  symptoms: Symptom[];
  patientId: string;
  showViewEncounter?: boolean;
  compact?: boolean;
}) => {
  const { t } = useTranslation();
  const { facilityId } = useCurrentFacilitySilently();
  const baseHeaderClasses =
    "text-center border-y border-l border-gray-200 bg-gray-50 p-1 text-gray-700 text-sm";

  const compactGrid = compact && (
    <ClinicalSummaryGrid
      className="@3xl/clinical-widget:hidden"
      items={symptoms.map((symptom) => ({
        id: symptom.id,
        name: symptom.code.display || symptom.code.code,
        dimmed: !ACTIVE_SYMPTOM_CLINICAL_STATUS.includes(
          symptom.clinical_status,
        ),
        note: symptom.note,
        createdBy: symptom.created_by,
        onViewEncounter: showViewEncounter
          ? () =>
              navigate({
                href: facilityId
                  ? `/facility/${facilityId}/patient/${patientId}/encounter/${symptom.encounter}/updates`
                  : `/organization/organizationId/patient/${patientId}/encounter/${symptom.encounter}/updates`,
              })
          : undefined,
        meta: [
          isCodePresent(symptom.body_site) && (
            <span key="body_site">{symptom.body_site.display}</span>
          ),
          hasOnset(symptom.onset) && (
            <OnsetMeta key="onset" onset={symptom.onset} />
          ),
          symptom.severity && (
            <SeverityMeta key="severity" severity={symptom.severity} />
          ),
          symptom.verification_status !== "confirmed" && (
            <span key="verification">{t(symptom.verification_status)}</span>
          ),
          symptom.clinical_status !== "active" && (
            <span key="status">{t(symptom.clinical_status)}</span>
          ),
          isOtherCode(symptom.code) && (
            <span key="not_coded" title={t("not_coded_description")}>
              {t("not_coded")}
            </span>
          ),
        ],
      }))}
    />
  );

  return (
    <>
      {compactGrid}
      {/* Mobile: Card layout */}
      {!compact && (
        <div className="block space-y-3 sm:hidden">
          {symptoms.map((symptom) => (
            <SymptomCard
              key={symptom.id}
              symptom={symptom}
              onViewEncounter={
                showViewEncounter
                  ? () =>
                      navigate({
                        href: facilityId
                          ? `/facility/${facilityId}/patient/${patientId}/encounter/${symptom.encounter}/updates`
                          : `/organization/organizationId/patient/${patientId}/encounter/${symptom.encounter}/updates`,
                      })
                  : undefined
              }
            />
          ))}
        </div>
      )}
      {/* Desktop: Table layout */}
      <div
        className={cn(
          "hidden overflow-x-auto",
          compact ? "-m-2.25 @3xl/clinical-widget:block" : "sm:block",
        )}
      >
        <div className={cn("min-w-2xl", !compact && "pb-2")}>
          <div
            className={cn(
              "grid grid-cols-[1fr_auto_auto_auto_auto_auto]",
              compact ? "gap-y-0" : "gap-y-2",
            )}
          >
            <div
              className={cn(
                "px-3 border border-r-0 border-gray-200 rounded-tl-lg bg-gray-50 py-1 text-gray-700 text-sm",
                compact && "rounded-none",
              )}
            >
              {t("symptom")}
            </div>

            <div className={cn(baseHeaderClasses)}>{t("status")}</div>

            <div className={cn(baseHeaderClasses)}>{t("severity")}</div>

            <div className={cn(baseHeaderClasses)}>{t("verification")}</div>

            <div className={cn(baseHeaderClasses, "border-r")}>
              {t("onset")}
            </div>

            <div
              className={cn(
                "text-center border border-l-0 border-gray-200 rounded-tr-lg bg-gray-50",
                compact && "rounded-none",
              )}
            ></div>

            {symptoms.map((symptom) => (
              <ClinicalInformationRow
                key={symptom.id}
                compact={compact}
                note={symptom.note}
                createdBy={symptom.created_by}
                onViewEncounter={
                  showViewEncounter
                    ? () =>
                        navigate({
                          href: facilityId
                            ? `/facility/${facilityId}/patient/${patientId}/encounter/${symptom.encounter}/updates`
                            : `/organization/organizationId/patient/${patientId}/encounter/${symptom.encounter}/updates`,
                        })
                    : undefined
                }
                columns={[
                  {
                    key: "display",
                    className:
                      "bg-gray-100 break-words whitespace-normal text-base font-semibold text-gray-900 rounded-l",
                    render: () => (
                      <div>
                        {symptom.code.display}
                        <NotCodedBadge code={symptom.code} className="ml-2" />
                        {isCodePresent(symptom.body_site) && (
                          <div className="text-sm font-normal text-gray-600">
                            {symptom.body_site.display}
                          </div>
                        )}
                      </div>
                    ),
                  },
                  {
                    key: "status",
                    render: () => (
                      <Badge
                        variant={
                          SYMPTOM_CLINICAL_STATUS_COLORS[
                            symptom.clinical_status
                          ]
                        }
                      >
                        {t(symptom.clinical_status)}
                      </Badge>
                    ),
                  },
                  {
                    key: "severity",
                    render: () => (
                      <Badge
                        variant={SYMPTOM_SEVERITY_COLORS[symptom.severity]}
                      >
                        {t(symptom.severity)}
                      </Badge>
                    ),
                  },
                  {
                    key: "verification",
                    render: () => (
                      <Badge
                        variant={
                          SYMPTOM_VERIFICATION_STATUS_COLORS[
                            symptom.verification_status
                          ]
                        }
                      >
                        {t(symptom.verification_status)}
                      </Badge>
                    ),
                  },
                  {
                    key: "onset",
                    render: () =>
                      symptom.onset?.onset_datetime ? (
                        <RelativeDateTooltip
                          date={symptom.onset.onset_datetime}
                        />
                      ) : (
                        "-"
                      ),
                  },
                ]}
              />
            ))}
          </div>
        </div>
      </div>
    </>
  );
};
