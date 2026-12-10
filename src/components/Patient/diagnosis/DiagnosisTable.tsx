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

import { formatDateTime, formatName } from "@/Utils/utils";
import { useCurrentFacilitySilently } from "@/pages/Facility/utils/useCurrentFacility";
import { isCodePresent, isOtherCode } from "@/types/base/code/code";
import {
  ACTIVE_DIAGNOSIS_CLINICAL_STATUS,
  DIAGNOSIS_CLINICAL_STATUS_COLORS,
  DIAGNOSIS_SEVERITY_COLORS,
  DIAGNOSIS_VERIFICATION_STATUS_COLORS,
  type Diagnosis,
} from "@/types/emr/diagnosis/diagnosis";

export const DiagnosisCard = ({
  diagnosis,
  onViewEncounter,
  compact = false,
  alwaysShowDetails = false,
  className,
}: {
  diagnosis: Diagnosis;
  onViewEncounter?: () => void;
  compact?: boolean;
  /** Display the complete shared record without an encounter link or note toggle. */
  alwaysShowDetails?: boolean;
  className?: string;
}) => {
  const [showNote, setShowNote] = useState(false);
  const { t } = useTranslation();
  return (
    <div className={cn("border shadow rounded-md p-2 bg-white", className)}>
      <div className="flex justify-between items-start flex-wrap gap-3">
        <div className="min-w-0 flex-1 font-semibold text-gray-900 break-words">
          {diagnosis.code.display || diagnosis.code.code}
          <NotCodedBadge code={diagnosis.code} className="ml-2" />
        </div>

        <div className="flex items-center gap-2">
          <Badge
            variant={
              DIAGNOSIS_CLINICAL_STATUS_COLORS[diagnosis.clinical_status]
            }
          >
            {t(diagnosis.clinical_status)}
          </Badge>
          {!alwaysShowDetails && (
            <DropdownMenu>
              <BadgeButtonDropdownTrigger note={diagnosis.note} />
              <DropdownMenuContent
                className="mx-1 w-28 text-xs p-1"
                align="end"
              >
                {diagnosis.note && (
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

                {(!!onViewEncounter || diagnosis.note) && (
                  <div className="my-1 border-t border-dashed border-gray-300" />
                )}

                <div className="p-1 text-xs">
                  <div className="text-gray-500">{t("reported_by")}:</div>
                  <div className="mt-1 flex items-center gap-1.5">
                    <Avatar
                      name={formatName(diagnosis.created_by, true)}
                      className="size-5"
                      imageUrl={diagnosis.created_by?.profile_picture_url}
                    />
                    <span className="font-medium text-gray-900 truncate">
                      {formatName(diagnosis.created_by)}
                    </span>
                  </div>
                </div>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>
      <div
        className={cn("flex flex-wrap", compact ? "mt-2 gap-3" : "mt-4 gap-8")}
      >
        {isCodePresent(diagnosis.body_site) && (
          <div>
            <div className="text-sm text-gray-600 mb-1">{t("body_site")}</div>
            <div className="text-sm text-gray-900">
              {diagnosis.body_site.display}
            </div>
          </div>
        )}
        <div>
          <div className="text-sm text-gray-600 mb-1">{t("verification")}</div>
          <Badge
            variant={
              DIAGNOSIS_VERIFICATION_STATUS_COLORS[
                diagnosis.verification_status
              ]
            }
          >
            {t(diagnosis.verification_status)}
          </Badge>
        </div>
        {diagnosis.severity && (
          <div>
            <div className="text-sm text-gray-600 mb-1">{t("severity")}</div>
            <Badge variant={DIAGNOSIS_SEVERITY_COLORS[diagnosis.severity]}>
              {t(diagnosis.severity)}
            </Badge>
          </div>
        )}
        <div className="min-w-0">
          <div className="text-sm text-gray-600 mb-1">{t("onset")}</div>
          {diagnosis.onset?.onset_datetime ? (
            <RelativeDateTooltip
              date={diagnosis.onset.onset_datetime}
              className="font-normal"
            />
          ) : (
            diagnosis.onset?.onset_string || (diagnosis.onset?.onset_age ?? "-")
          )}
          {alwaysShowDetails && diagnosis.onset?.note && (
            <p className="mt-1 whitespace-pre-wrap break-words text-sm text-gray-600">
              {diagnosis.onset.note}
            </p>
          )}
        </div>
        {alwaysShowDetails && (
          <div>
            <div className="text-sm text-gray-600 mb-1">{t("category")}</div>
            <div className="text-sm">
              {t(`Diagnosis_${diagnosis.category}__title`, {
                defaultValue: diagnosis.category.replaceAll("_", " "),
              })}
            </div>
          </div>
        )}
        {alwaysShowDetails && diagnosis.created_by && (
          <div>
            <div className="text-sm text-gray-600 mb-1">{t("reported_by")}</div>
            <div className="text-sm break-words">
              {formatName(diagnosis.created_by)}
            </div>
          </div>
        )}
        {alwaysShowDetails && diagnosis.recorded_date && (
          <div>
            <div className="text-sm text-gray-600 mb-1">
              {t("recorded_date")}
            </div>
            <div className="text-sm">
              {formatDateTime(diagnosis.recorded_date)}
            </div>
          </div>
        )}
      </div>
      {(alwaysShowDetails || showNote) && diagnosis.note && (
        <div className="col-span-full relative border border-gray-200 p-2 bg-gray-50 rounded mt-2 rounded-t-none">
          <div className="text-sm font-semibold text-gray-800">
            {t("note")}
            {":"}
          </div>

          {!alwaysShowDetails && (
            <Button
              variant="link"
              className="absolute top-0 right-2 flex items-center gap-1 p-0 text-sm"
              onClick={() => setShowNote(false)}
            >
              <X />
              {t("hide_note")}
            </Button>
          )}

          <p className="text-sm text-gray-700 whitespace-pre-wrap pr-8 max-w-full break-words mt-2">
            {diagnosis.note}
          </p>
        </div>
      )}
    </div>
  );
};
export const DiagnosisTable = ({
  diagnoses,
  patientId,
  showViewEncounter = true,
  compact = false,
}: {
  diagnoses: Diagnosis[];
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
      items={diagnoses.map((diagnosis) => ({
        id: diagnosis.id,
        name: diagnosis.code.display || diagnosis.code.code,
        dimmed: !ACTIVE_DIAGNOSIS_CLINICAL_STATUS.includes(
          diagnosis.clinical_status,
        ),
        note: diagnosis.note,
        createdBy: diagnosis.created_by,
        onViewEncounter: showViewEncounter
          ? () =>
              navigate({
                href: facilityId
                  ? `/facility/${facilityId}/patient/${patientId}/encounter/${diagnosis.encounter}/updates`
                  : `/organization/organizationId/patient/${patientId}/encounter/${diagnosis.encounter}/updates`,
              })
          : undefined,
        meta: [
          isCodePresent(diagnosis.body_site) && (
            <span key="body_site">{diagnosis.body_site.display}</span>
          ),
          hasOnset(diagnosis.onset) && (
            <OnsetMeta key="onset" onset={diagnosis.onset} />
          ),
          diagnosis.severity && (
            <SeverityMeta key="severity" severity={diagnosis.severity} />
          ),
          diagnosis.category === "chronic_condition" && (
            <span key="category">{t("clinical_summary_chronic")}</span>
          ),
          diagnosis.verification_status !== "confirmed" && (
            <span key="verification">{t(diagnosis.verification_status)}</span>
          ),
          diagnosis.clinical_status !== "active" && (
            <span key="status">{t(diagnosis.clinical_status)}</span>
          ),
          isOtherCode(diagnosis.code) && (
            <NotCodedBadge
              key="not_coded"
              code={diagnosis.code}
              variant="text"
            />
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
          {diagnoses.map((diagnosis) => (
            <DiagnosisCard
              key={diagnosis.id}
              diagnosis={diagnosis}
              onViewEncounter={
                showViewEncounter
                  ? () =>
                      navigate({
                        href: facilityId
                          ? `/facility/${facilityId}/patient/${patientId}/encounter/${diagnosis.encounter}/updates`
                          : `/organization/organizationId/patient/${patientId}/encounter/${diagnosis.encounter}/updates`,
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
        <div className={cn("min-w-xl", !compact && "pb-2")}>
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
              {t("diagnosis")}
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

            {diagnoses.map((diagnosis) => (
              <ClinicalInformationRow
                key={diagnosis.id}
                compact={compact}
                note={diagnosis.note}
                createdBy={diagnosis.created_by}
                onViewEncounter={
                  showViewEncounter
                    ? () =>
                        navigate({
                          href: facilityId
                            ? `/facility/${facilityId}/patient/${patientId}/encounter/${diagnosis.encounter}/updates`
                            : `/organization/organizationId/patient/${patientId}/encounter/${diagnosis.encounter}/updates`,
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
                        {diagnosis.code.display}
                        <NotCodedBadge code={diagnosis.code} className="ml-2" />
                        {isCodePresent(diagnosis.body_site) && (
                          <div className="text-sm font-normal text-gray-600">
                            {diagnosis.body_site.display}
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
                          DIAGNOSIS_CLINICAL_STATUS_COLORS[
                            diagnosis.clinical_status
                          ]
                        }
                      >
                        {t(diagnosis.clinical_status)}
                      </Badge>
                    ),
                  },
                  {
                    key: "severity",
                    render: () =>
                      diagnosis.severity ? (
                        <Badge
                          variant={
                            DIAGNOSIS_SEVERITY_COLORS[diagnosis.severity]
                          }
                        >
                          {t(diagnosis.severity)}
                        </Badge>
                      ) : (
                        "-"
                      ),
                  },
                  {
                    key: "verification",
                    render: () => (
                      <Badge
                        variant={
                          DIAGNOSIS_VERIFICATION_STATUS_COLORS[
                            diagnosis.verification_status
                          ]
                        }
                      >
                        {t(diagnosis.verification_status)}
                      </Badge>
                    ),
                  },
                  {
                    key: "onset",
                    render: () =>
                      diagnosis.onset?.onset_datetime ? (
                        <RelativeDateTooltip
                          date={diagnosis.onset.onset_datetime}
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
