import { formatDistanceToNow, startOfMinute, subDays } from "date-fns";
import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import CareIcon from "@/CAREUI/icons/CareIcon";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

import { ComboboxQuantityInput } from "@/components/Common/ComboboxQuantityInput";
import { FormattedDosage } from "@/components/Medicine/FormattedDosage";
import {
  getDosageFromInstruction,
  NOT_GIVEN_STATUSES,
} from "@/components/Medicine/MedicationAdministration/utils";
import { formatDuration, formatFrequency } from "@/components/Medicine/utils";
import ValueSetSelect from "@/components/Questionnaire/ValueSetSelect";

import { formatName } from "@/Utils/utils";
import {
  MEDICATION_ADMINISTRATION_STATUS,
  MedicationAdministrationRequest,
  MedicationAdministrationStatus,
} from "@/types/emr/medicationAdministration/medicationAdministration";
import {
  ACTIVE_MEDICATION_STATUSES,
  displayMedicationName,
  DOSAGE_UNITS_CODES,
  DosageQuantity,
  getMedicationActiveWindow,
  MedicationRequestRead,
} from "@/types/emr/medicationRequest/medicationRequest";
import {
  type AdministrableProductType,
  ProductKnowledgeType,
} from "@/types/inventory/productKnowledge/productKnowledge";

interface MedicineAdminFormProps {
  /** The prescription being administered; absent when there is none. */
  medication?: MedicationRequestRead;
  /**
   * Name of what is given when there is no prescription. Leave it out when the
   * name already heads the form.
   */
  productName?: string;
  lastAdministeredDate?: string;
  lastAdministeredBy?: string;
  administrationRequest: MedicationAdministrationRequest;
  onChange: (request: MedicationAdministrationRequest) => void;
  onMedicationChange?: (medication: MedicationRequestRead) => void;
  formId: string;
  productType: AdministrableProductType;
  isValid?: (valid: boolean) => void;
  compact?: boolean;
  otherGroupRequests?: MedicationRequestRead[];
}

interface DosageInstructionSelectorProps {
  medication: MedicationRequestRead;
  selectedIndex: number;
  onSelect: (index: number) => void;
  formId: string;
}

// An administration does not store which instruction it followed, so infer it
// from the recorded dose.
function findSelectedDosageIndex(
  medication: MedicationRequestRead,
  administrationRequest: MedicationAdministrationRequest,
): number {
  const idx = medication.dosage_instruction.findIndex((di) => {
    const doseValue = di.dose_and_rate?.dose_quantity?.value;
    const doseUnit = di.dose_and_rate?.dose_quantity?.unit?.code;
    return (
      doseValue === administrationRequest.dosage?.dose?.value &&
      doseUnit === administrationRequest.dosage?.dose?.unit?.code
    );
  });
  if (idx >= 0) return idx;
  // A saved partial amount matches no instruction exactly, so match on the unit.
  const unitCode = administrationRequest.dosage?.dose?.unit?.code;
  const unitIdx = unitCode
    ? medication.dosage_instruction.findIndex(
        (di) => di.dose_and_rate?.dose_quantity?.unit?.code === unitCode,
      )
    : -1;
  return unitIdx >= 0 ? unitIdx : 0;
}

const DosageInstructionSelector: React.FC<DosageInstructionSelectorProps> = ({
  medication,
  selectedIndex,
  onSelect,
  formId,
}) => {
  const { t } = useTranslation();
  const hasSingleInstruction = medication.dosage_instruction.length === 1;
  const allDosagesAreSame = medication.dosage_instruction.every(
    (di, _, arr) => {
      const firstDose = arr[0]?.dose_and_rate?.dose_quantity;
      const currentDose = di.dose_and_rate?.dose_quantity;
      return (
        firstDose?.value === currentDose?.value &&
        firstDose?.unit?.code === currentDose?.unit?.code
      );
    },
  );

  // If there's only one instruction or all dosages are the same, show read-only display)
  if (hasSingleInstruction || allDosagesAreSame) {
    return (
      <div className="space-y-2">
        {medication.dosage_instruction.map((di, idx) => (
          <div
            key={idx}
            className="grid grid-cols-2 md:grid-cols-4 gap-4 p-3 bg-gray-50 rounded-lg"
          >
            <div>
              <Label className="text-xs text-gray-500">{t("dosage")}</Label>
              <p className="font-medium">
                <FormattedDosage instruction={di} />
              </p>
            </div>
            <div>
              <Label className="text-xs text-gray-500">{t("frequency")}</Label>
              <p className="font-medium">{formatFrequency(di) || "-"}</p>
            </div>
            <div>
              <Label className="text-xs text-gray-500">{t("route")}</Label>
              <p className="font-medium">{di?.route?.display || t("oral")}</p>
            </div>
            <div>
              <Label className="text-xs text-gray-500">{t("duration")}</Label>
              <p className="font-medium">{formatDuration(di) || "-"}</p>
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <Label>{t("select_dosage_instruction")}</Label>
      <RadioGroup
        value={String(selectedIndex)}
        onValueChange={(value) => onSelect(parseInt(value, 10))}
        className="space-y-2"
      >
        {medication.dosage_instruction.map((di, idx) => {
          const isSelected = idx === selectedIndex;
          return (
            <Label
              key={idx}
              className={cn(
                "flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-colors",
                isSelected
                  ? "bg-primary-50 border-primary-300"
                  : "bg-gray-50 border-gray-200 hover:border-gray-300",
              )}
            >
              <RadioGroupItem
                value={String(idx)}
                id={`${formId}-dosage-${idx}`}
                className="mt-1"
              />
              <div className="flex-1 grid grid-cols-2 md:grid-cols-4 gap-4">
                <div>
                  <span className="text-xs text-gray-500">{t("dosage")}</span>
                  <p className="font-medium">
                    <FormattedDosage instruction={di} />
                  </p>
                </div>
                <div>
                  <span className="text-xs text-gray-500">
                    {t("frequency")}
                  </span>
                  <p className="font-medium">{formatFrequency(di) || "-"}</p>
                </div>
                <div>
                  <span className="text-xs text-gray-500">{t("route")}</span>
                  <p className="font-medium">
                    {di?.route?.display || t("oral")}
                  </p>
                </div>
                <div>
                  <span className="text-xs text-gray-500">{t("duration")}</span>
                  <p className="font-medium">{formatDuration(di) || "-"}</p>
                </div>
              </div>
            </Label>
          );
        })}
      </RadioGroup>
    </div>
  );
};

interface UnprescribedDosageInputProps {
  administrationRequest: MedicationAdministrationRequest;
  onChange: (request: MedicationAdministrationRequest) => void;
  formId: string;
  isDoseRequired: boolean;
  isDoseMissing: boolean;
}

const UnprescribedDosageInput: React.FC<UnprescribedDosageInputProps> = ({
  administrationRequest,
  onChange,
  formId,
  isDoseRequired,
  isDoseMissing,
}) => {
  const { t } = useTranslation();
  const isEditing = !!administrationRequest.id;
  const dosage = administrationRequest.dosage;
  const unit = dosage?.dose?.unit;

  return (
    <div className="grid grid-cols-1 gap-x-3 gap-y-6 sm:grid-cols-2">
      <div className="space-y-2">
        <Label htmlFor={`${formId}-dose`}>
          {t("dose")}
          {isDoseRequired && <span className="text-destructive">*</span>}
        </Label>
        <ComboboxQuantityInput
          id={`${formId}-dose`}
          quantity={dosage?.dose}
          // Enter picks the first unit listed, so the current one comes first
          units={
            unit && [
              unit,
              ...DOSAGE_UNITS_CODES.filter(({ code }) => code !== unit.code),
            ]
          }
          onChange={(dose) =>
            onChange({
              ...administrationRequest,
              dosage: {
                ...dosage,
                // Clearing the amount keeps the unit
                dose:
                  (dose as DosageQuantity | null) ??
                  (dosage?.dose && { ...dosage.dose, value: "" }),
              },
            })
          }
          disabled={isEditing}
          aria-describedby={isDoseMissing ? `${formId}-dose-hint` : undefined}
        />
        {isDoseMissing && (
          <p
            id={`${formId}-dose-hint`}
            className="text-sm text-soft-foreground"
          >
            {t("enter_dose_given")}
          </p>
        )}
      </div>
      <div className="space-y-2 *:w-full">
        <Label>{t("route")}</Label>
        <ValueSetSelect
          system="system-route"
          value={dosage?.route}
          onSelect={(route) =>
            onChange({
              ...administrationRequest,
              dosage: { ...dosage, route },
            })
          }
          placeholder={t("select_route")}
          aria-label={t("route")}
          disabled={isEditing}
        />
      </div>
    </div>
  );
};

export const MedicineAdminForm: React.FC<MedicineAdminFormProps> = ({
  medication,
  productName,
  lastAdministeredDate,
  lastAdministeredBy,
  administrationRequest,
  onChange,
  onMedicationChange,
  formId,
  isValid,
  compact = false,
  otherGroupRequests,
  productType,
}) => {
  const { t } = useTranslation();

  const [startTimeError, setStartTimeError] = useState("");
  const [endTimeError, setEndTimeError] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(
    !!administrationRequest.id ||
      administrationRequest.occurrence_period_start !==
        administrationRequest.occurrence_period_end,
  );

  // Ended, cancelled and erroneous prescriptions cannot be administered, so
  // list only the active ones, and only when there is another to switch to.
  const activeGroupRequests =
    otherGroupRequests?.filter((req) =>
      ACTIVE_MEDICATION_STATUSES.includes(
        req.status as (typeof ACTIVE_MEDICATION_STATUSES)[number],
      ),
    ) ?? [];
  const showGroupRequests = activeGroupRequests.some(
    (req) => req.id !== medication?.id,
  );

  const [dosageIndex, setDosageIndex] = useState(() =>
    medication ? findSelectedDosageIndex(medication, administrationRequest) : 0,
  );
  // Amount actually administered, which can be less than the prescribed dose.
  // When left blank, the prescribed dose is recorded.
  const [amount, setAmount] = useState("");
  const prescribedDose =
    medication?.dosage_instruction[dosageIndex]?.dose_and_rate?.dose_quantity;
  // A saved record shows the dose that was recorded, with its own unit. An
  // unprescribed medicine has its dose entered directly, so it has no amount.
  const displayedDose =
    medication &&
    (administrationRequest.id
      ? administrationRequest.dosage?.dose
      : prescribedDose);
  // Giving none is recorded with the "Not Done" status, not as a zero amount.
  const amountError =
    amount && !(Number(amount) > 0)
      ? t("amount_must_be_greater_than_zero")
      : "";

  const handleDosageSelect = (index: number) => {
    const instruction = medication?.dosage_instruction[index];
    if (!instruction) return;
    setDosageIndex(index);
    setAmount("");
    onChange({
      ...administrationRequest,
      dosage: getDosageFromInstruction(instruction),
    });
  };

  const handleAmountChange = (value: string) => {
    if (!prescribedDose) return;
    setAmount(value);
    onChange({
      ...administrationRequest,
      dosage: {
        ...administrationRequest.dosage,
        dose: {
          value: value || prescribedDose.value,
          unit: prescribedDose.unit,
        },
      },
    });
  };

  const validateDateTime = (date: Date, isStartTime: boolean): string => {
    const now = startOfMinute(new Date());
    const startTime = startOfMinute(
      new Date(administrationRequest.occurrence_period_start),
    );
    date = startOfMinute(date);

    if (date > now) {
      return t(
        isStartTime ? "start_time_future_error" : "end_time_future_error",
      );
    }

    return date < startTime ? t("end_time_before_start_error") : "";
  };

  // A new unprescribed administration has no prescribed dose to fall back on
  const isDoseRequired =
    !medication &&
    !administrationRequest.id &&
    !NOT_GIVEN_STATUSES.includes(administrationRequest.status);
  const isDoseMissing =
    isDoseRequired && !(Number(administrationRequest.dosage?.dose?.value) > 0);

  // Validate and notify parent whenever times change
  useEffect(() => {
    if (!administrationRequest.occurrence_period_start || isDoseMissing) {
      isValid?.(false);
      return;
    }

    const startDate = new Date(administrationRequest.occurrence_period_start);
    const startError = validateDateTime(startDate, true);
    setStartTimeError(startError);

    // Only validate end time if status is completed or if end time is provided
    if (
      administrationRequest.status === "completed" ||
      administrationRequest.occurrence_period_end
    ) {
      if (!administrationRequest.occurrence_period_end) {
        isValid?.(false);
        return;
      }
      const endDate = new Date(administrationRequest.occurrence_period_end);
      const endError = validateDateTime(endDate, false);
      setEndTimeError(endError);
      isValid?.(!startError && !endError && !amountError);
    } else {
      setEndTimeError("");
      isValid?.(!startError && !amountError);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    administrationRequest.occurrence_period_start,
    administrationRequest.occurrence_period_end,
    administrationRequest.status,
    amountError,
    isDoseMissing,
  ]);

  const handleDateChange = (newTime: string, isStartTime: boolean) => {
    const date = new Date(newTime);

    // Preserve existing time if available
    const existingDateStr = isStartTime
      ? administrationRequest.occurrence_period_start
      : administrationRequest.occurrence_period_end;

    if (existingDateStr) {
      const existingDate = new Date(existingDateStr);
      date.setHours(existingDate.getHours());
      date.setMinutes(existingDate.getMinutes());
    }

    onChange({
      ...administrationRequest,
      ...(isStartTime
        ? {
            occurrence_period_start: date.toISOString(),
            occurrence_period_end: date.toISOString(),
          }
        : {
            occurrence_period_end: date.toISOString(),
          }),
    });
  };

  const formatTime = (date: string | undefined) => {
    if (!date) return "";
    try {
      const dateObj = new Date(date);
      if (isNaN(dateObj.getTime())) return "";
      return `${dateObj.getHours().toString().padStart(2, "0")}:${dateObj
        .getMinutes()
        .toString()
        .padStart(2, "0")}`;
    } catch {
      return "";
    }
  };

  const handleTimeChange = (
    event: React.ChangeEvent<HTMLInputElement>,
    isStartTime: boolean,
  ) => {
    const [hours, minutes] = event.target.value.split(":").map(Number);
    if (isNaN(hours) || isNaN(minutes)) return;

    const dateStr = isStartTime
      ? administrationRequest.occurrence_period_start
      : administrationRequest.occurrence_period_end;

    if (!dateStr) return;

    const currentDate = new Date(dateStr);
    if (isNaN(currentDate.getTime())) return;

    currentDate.setHours(hours);
    currentDate.setMinutes(minutes);

    onChange({
      ...administrationRequest,
      ...(isStartTime
        ? {
            occurrence_period_start: currentDate.toISOString(),
            occurrence_period_end: currentDate.toISOString(),
          }
        : {
            occurrence_period_end: currentDate.toISOString(),
          }),
    });
  };

  const handleAdministerNow = () => {
    const now = new Date().toISOString();
    onChange({
      ...administrationRequest,
      status: "completed",
      occurrence_period_start: now,
      occurrence_period_end: now,
    });
    setShowAdvanced(false);
  };

  // Non-blocking warning: administering outside the prescribed window (before it
  // starts or after it ends) is allowed — e.g. back-dating an early dose or a
  // late catch-up — but must always be flagged so it's a deliberate choice.
  const activeWindow = medication && getMedicationActiveWindow(medication);
  const adminStart = administrationRequest.occurrence_period_start
    ? new Date(administrationRequest.occurrence_period_start)
    : undefined;
  const outOfRange =
    !!adminStart &&
    !!activeWindow &&
    ((activeWindow.start instanceof Date &&
      !isNaN(activeWindow.start.getTime()) &&
      adminStart < activeWindow.start) ||
      (!!activeWindow.end && adminStart > activeWindow.end));
  const outOfRangeWarning = outOfRange ? (
    <p className="text-xs text-amber-600">
      {t("administration_out_of_range_warning")}
    </p>
  ) : null;

  // Future dates are never allowed; for a prescription, dates more than a day
  // before it was authored are not allowed either.
  const isDateDisabled = (date: Date) => {
    if (date > new Date()) return true;
    return !!medication && date < subDays(new Date(medication.authored_on), 1);
  };

  // Compact mode for sheet - simplified form
  if (compact) {
    return (
      <div className="space-y-4">
        {/* Quick Actions */}
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant={!showAdvanced ? "default" : "outline"}
            size="sm"
            className={cn(
              "flex-1",
              !showAdvanced && "bg-green-600 hover:bg-green-700",
            )}
            onClick={handleAdministerNow}
          >
            <CareIcon icon="l-check-circle" className="size-4 mr-1.5" />
            {productType === ProductKnowledgeType.medication
              ? t("administer_now")
              : t("record_intake_now")}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowAdvanced(!showAdvanced)}
            className="text-gray-600"
          >
            <CareIcon
              icon={showAdvanced ? "l-angle-up" : "l-angle-down"}
              className="size-4 mr-1"
            />
            {showAdvanced ? t("less_options") : t("more_options")}
          </Button>
        </div>

        {/* Status Badge */}
        <div className="flex items-center gap-2">
          <span className="text-sm text-gray-500">{t("status")}:</span>
          <Badge
            variant={
              administrationRequest.status === "completed"
                ? "green"
                : administrationRequest.status === "in_progress"
                  ? "blue"
                  : "secondary"
            }
          >
            {t(administrationRequest.status)}
          </Badge>
        </div>

        {/* Advanced Options */}
        {showAdvanced && (
          <div className="space-y-4 pt-2 border-t border-gray-200">
            {/* Status Select */}
            <div className="space-y-2">
              <Label className="text-sm">{t("status")}</Label>
              <Select
                value={administrationRequest.status}
                onValueChange={(value: MedicationAdministrationStatus) => {
                  const newRequest = {
                    ...administrationRequest,
                    status: value,
                  };

                  if (value === "in_progress" || value === "not_done") {
                    delete newRequest.occurrence_period_end;
                  } else if (
                    value === "completed" &&
                    !administrationRequest.occurrence_period_end
                  ) {
                    newRequest.occurrence_period_end =
                      administrationRequest.occurrence_period_start;
                  }

                  onChange(newRequest);
                }}
              >
                <SelectTrigger className="h-9">
                  <SelectValue placeholder={t("select_status")} />
                </SelectTrigger>
                <SelectContent>
                  {MEDICATION_ADMINISTRATION_STATUS.map((status) => (
                    <SelectItem key={status} value={status}>
                      {t(status)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Time Selection */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label className="text-sm">{t("start_time")}</Label>
                <div className="flex gap-2">
                  <DatePicker
                    date={
                      administrationRequest.occurrence_period_start
                        ? new Date(
                            administrationRequest.occurrence_period_start,
                          )
                        : undefined
                    }
                    onChange={(date) => {
                      if (!date) return;
                      handleDateChange(date.toISOString(), true);
                    }}
                    disabled={isDateDisabled}
                    className="flex-1"
                  />
                  <Input
                    type="time"
                    className="w-24 text-sm"
                    value={formatTime(
                      administrationRequest.occurrence_period_start,
                    )}
                    onChange={(e) => handleTimeChange(e, true)}
                  />
                </div>
                {startTimeError && (
                  <p className="text-xs text-red-500">{startTimeError}</p>
                )}
                {outOfRangeWarning}
              </div>
              <div className="space-y-2">
                <Label className="text-sm">{t("end_time")}</Label>
                <div className="flex gap-2">
                  <DatePicker
                    date={
                      administrationRequest.occurrence_period_end
                        ? new Date(administrationRequest.occurrence_period_end)
                        : undefined
                    }
                    onChange={(date) => {
                      if (!date) return;
                      handleDateChange(date.toISOString(), false);
                    }}
                    disabled={isDateDisabled}
                    className="flex-1"
                    disablePicker={
                      administrationRequest.status === "in_progress"
                    }
                  />
                  <Input
                    type="time"
                    className="w-24 text-sm"
                    value={formatTime(
                      administrationRequest.occurrence_period_end,
                    )}
                    onChange={(e) => handleTimeChange(e, false)}
                    disabled={administrationRequest.status === "in_progress"}
                  />
                </div>
                {endTimeError && (
                  <p className="text-xs text-red-500">{endTimeError}</p>
                )}
              </div>
            </div>

            {/* Notes */}
            <div className="space-y-2">
              <Label className="text-sm">{t("notes")}</Label>
              <Textarea
                name={`${formId}notes`}
                value={administrationRequest.note || ""}
                onChange={(e) =>
                  onChange({ ...administrationRequest, note: e.target.value })
                }
                placeholder={t("add_notes_optional")}
                rows={2}
                className="resize-none text-sm"
              />
            </div>
          </div>
        )}
      </div>
    );
  }

  // Full form mode for dialog
  return (
    <div className="space-y-6">
      {(medication || productName) && (
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-lg font-semibold">
              {medication ? displayMedicationName(medication) : productName}
            </h3>
            {!medication && (
              <Badge variant="secondary">{t("not_prescribed")}</Badge>
            )}
          </div>
          {medication && lastAdministeredDate && (
            <p className="text-sm text-gray-500">
              {t("last_administered")}{" "}
              {formatDistanceToNow(new Date(lastAdministeredDate))} {t("ago")}
              {lastAdministeredBy && (
                <>
                  {" · "}
                  {t("recorded_by")} {lastAdministeredBy}
                </>
              )}
            </p>
          )}
          {medication && (
            <p className="text-sm text-gray-500">
              {t("prescribed")}{" "}
              {formatDistanceToNow(
                new Date(medication.authored_on || medication.created_date),
              )}{" "}
              {t("ago")}
              {medication.requester && (
                <>
                  {" "}
                  {t("by")} {formatName(medication.requester)}
                </>
              )}
            </p>
          )}
        </div>
      )}

      {medication ? (
        <DosageInstructionSelector
          medication={medication}
          selectedIndex={dosageIndex}
          onSelect={handleDosageSelect}
          formId={formId}
        />
      ) : (
        <UnprescribedDosageInput
          administrationRequest={administrationRequest}
          onChange={onChange}
          formId={formId}
          isDoseRequired={isDoseRequired}
          isDoseMissing={isDoseMissing}
        />
      )}

      {/* Active prescriptions in the group */}
      {showGroupRequests && (
        <div className="p-3 bg-gray-50 rounded-lg border border-gray-200">
          <div className="flex items-center gap-2 text-sm text-gray-500 mb-2">
            <CareIcon icon="l-clipboard-notes" className="size-4" />
            <span>{t("all_prescriptions_in_group")}</span>
          </div>
          <div className="space-y-1.5">
            {activeGroupRequests.map((req) => {
              const isCurrentMedication = req.id === medication?.id;
              const canSelect = !isCurrentMedication && onMedicationChange;
              const instructionSummaries = req.dosage_instruction.map((di) => {
                const freq = formatFrequency(di);
                return { di, freq };
              });
              return (
                <Button
                  variant="outline"
                  type="button"
                  key={req.id}
                  onClick={() => canSelect && onMedicationChange(req)}
                  disabled={isCurrentMedication}
                  className={cn(
                    "h-auto justify-start whitespace-normal",
                    cn(
                      "flex items-center justify-between w-full px-3 py-2 rounded-md text-sm border text-left transition-colors",
                      isCurrentMedication
                        ? "bg-primary-50 border-primary-200 cursor-default"
                        : "bg-white border-gray-100 hover:bg-gray-50 hover:border-gray-200 cursor-pointer",
                    ),
                  )}
                >
                  <div className="flex items-center gap-2">
                    {isCurrentMedication && (
                      <CareIcon
                        icon="l-check-circle"
                        className="size-4 text-primary-600"
                      />
                    )}
                    <div className="flex flex-col gap-0.5">
                      {instructionSummaries.map((summary, idx) => (
                        <div key={idx} className="flex items-center gap-1">
                          <span
                            className={
                              isCurrentMedication
                                ? "text-primary-700 font-medium"
                                : "text-gray-700"
                            }
                          >
                            <FormattedDosage instruction={summary.di} />
                          </span>
                          {summary.freq && (
                            <span
                              className={
                                isCurrentMedication
                                  ? "text-primary-500"
                                  : "text-gray-400"
                              }
                            >
                              · {summary.freq}
                            </span>
                          )}
                        </div>
                      ))}
                      {req.note && (
                        <div className="text-xs text-gray-500 italic whitespace-pre-wrap break-words">
                          {req.note}
                        </div>
                      )}
                    </div>
                  </div>
                  <Badge
                    variant={req.status === "active" ? "green" : "secondary"}
                    className="text-xs"
                  >
                    {t(req.status)}
                  </Badge>
                </Button>
              );
            })}
          </div>
        </div>
      )}

      <div className="space-y-2">
        <Label>{t("status")}</Label>
        <Select
          value={administrationRequest.status}
          onValueChange={(value: MedicationAdministrationStatus) => {
            const newRequest = { ...administrationRequest, status: value };

            if (value === "in_progress" || value === "not_done") {
              delete newRequest.occurrence_period_end;
            } else if (
              value === "completed" &&
              !administrationRequest.occurrence_period_end
            ) {
              newRequest.occurrence_period_end =
                administrationRequest.occurrence_period_start;
            }

            onChange(newRequest);
          }}
        >
          <SelectTrigger>
            <SelectValue placeholder={t("select_status")} />
          </SelectTrigger>
          <SelectContent>
            {MEDICATION_ADMINISTRATION_STATUS.map((status) => (
              <SelectItem key={status} value={status}>
                {t(status)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {displayedDose && (
        <div className="space-y-2">
          <Label htmlFor={`${formId}-amount`}>{t("amount_administered")}</Label>
          <div className="flex items-center gap-2">
            <Input
              id={`${formId}-amount`}
              type="number"
              min={0}
              step="any"
              className="w-full sm:max-w-40"
              placeholder={prescribedDose?.value}
              value={
                administrationRequest.id ? (displayedDose.value ?? "") : amount
              }
              onChange={(e) => handleAmountChange(e.target.value)}
              disabled={!!administrationRequest.id}
              aria-invalid={!!amountError}
              aria-describedby={
                amountError
                  ? `${formId}-amount-unit ${formId}-amount-error`
                  : `${formId}-amount-unit`
              }
            />
            <span
              id={`${formId}-amount-unit`}
              className="text-sm text-gray-600"
            >
              {displayedDose.unit?.display}
            </span>
          </div>
          {amountError && (
            <p id={`${formId}-amount-error`} className="text-sm text-red-500">
              {amountError}
            </p>
          )}
        </div>
      )}

      <div className="space-y-2">
        <Label>{t("administration_notes")}</Label>
        <Textarea
          name={`${formId}notes`}
          value={administrationRequest.note || ""}
          onChange={(e) =>
            onChange({ ...administrationRequest, note: e.target.value })
          }
          placeholder={t("add_notes_optional")}
          rows={2}
        />
      </div>

      <div className="space-y-2">
        <Label>{t("start_time")}</Label>
        <div className="flex flex-col sm:flex-row gap-2">
          <DatePicker
            date={
              administrationRequest.occurrence_period_start
                ? new Date(administrationRequest.occurrence_period_start)
                : undefined
            }
            onChange={(date) => {
              if (!date) return;
              handleDateChange(date.toISOString(), true);
            }}
            disabled={isDateDisabled}
            disablePicker={!!administrationRequest.id}
            className="sm:flex-1"
          />
          <Input
            type="time"
            className="w-full sm:max-w-40 text-sm sm:text-base"
            value={formatTime(administrationRequest.occurrence_period_start)}
            onChange={(e) => handleTimeChange(e, true)}
            disabled={!!administrationRequest.id}
          />
        </div>
        {startTimeError && (
          <p className="text-sm text-red-500">{startTimeError}</p>
        )}
        {outOfRangeWarning}
      </div>

      <div className="space-y-2">
        <Label>{t("end_time")}</Label>
        <div className="flex flex-col sm:flex-row gap-2">
          <DatePicker
            date={
              administrationRequest.occurrence_period_end
                ? new Date(administrationRequest.occurrence_period_end)
                : undefined
            }
            onChange={(date) => {
              if (!date) return;
              handleDateChange(date.toISOString(), false);
            }}
            disabled={isDateDisabled}
            className="sm:flex-1"
            disablePicker={
              !!administrationRequest.id ||
              administrationRequest.status === "in_progress"
            }
          />
          <Input
            type="time"
            className="w-full sm:max-w-40 text-sm sm:text-base"
            value={formatTime(administrationRequest.occurrence_period_end)}
            onChange={(e) => handleTimeChange(e, false)}
            disabled={
              !!administrationRequest.id ||
              administrationRequest.status === "in_progress"
            }
          />
        </div>
        {endTimeError && <p className="text-sm text-red-500">{endTimeError}</p>}
      </div>
    </div>
  );
};
