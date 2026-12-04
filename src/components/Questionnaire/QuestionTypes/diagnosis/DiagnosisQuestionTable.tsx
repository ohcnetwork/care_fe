import { format } from "date-fns";
import { CircleMinus, EllipsisVertical, Lock, NotebookPen } from "lucide-react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CombinedDatePicker } from "@/components/ui/combined-date-picker";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Indicator } from "@/components/ui/indicator";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

import { BodySiteSelect } from "@/components/Questionnaire/BodySiteSelect";

import { dateQueryString } from "@/Utils/utils";
import { cn } from "@/lib/utils";
import {
  DIAGNOSIS_CLINICAL_STATUS,
  DIAGNOSIS_VERIFICATION_STATUS,
  DiagnosisClinicalStatus,
  DiagnosisRequest,
  DiagnosisSeverity,
  DiagnosisVerificationStatus,
} from "@/types/emr/diagnosis/diagnosis";

import {
  DIAGNOSIS_SEVERITY_ORDER,
  DIAGNOSIS_STATUS_TONE,
  ONSET_DATE_FORMAT,
  diagnosisKey,
  onsetDate,
} from "./diagnosisDisplay";

interface DiagnosisQuestionTableProps {
  diagnoses: DiagnosisRequest[];
  rowDisabled: (index: number) => boolean;
  /** Key of a just-added row: its body site picker opens as it mounts. */
  openSiteFor: string | null;
  onSiteOpenHandled: () => void;
  onUpdate: (index: number, updates: Partial<DiagnosisRequest>) => void;
  onRemove: (index: number) => void;
}

/**
 * Desktop diagnoses: one table row per diagnosis, with its note on a second
 * row. In a narrow container each diagnosis stacks into a two-column grid.
 */
export function DiagnosisQuestionTable({
  diagnoses,
  rowDisabled,
  openSiteFor,
  onSiteOpenHandled,
  onUpdate,
  onRemove,
}: DiagnosisQuestionTableProps) {
  const { t } = useTranslation();
  return (
    <div className="@container">
      <Table className="table-fixed @max-4xl:block">
        <TableHeader className="@max-4xl:hidden">
          <TableRow className="bg-gray-50">
            <TableHead className="w-1/5">{t("diagnosis")}</TableHead>
            <TableHead className="w-1/5">{t("body_site")}</TableHead>
            <TableHead>{t("status")}</TableHead>
            <TableHead>{t("onset")}</TableHead>
            <TableHead>{t("severity")}</TableHead>
            <TableHead>{t("verification")}</TableHead>
            <TableHead className="w-14">
              <span className="sr-only">{t("actions")}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        {diagnoses.map((diagnosis, index) => {
          const key = diagnosisKey(diagnosis);
          return (
            <DiagnosisTableRow
              key={key}
              diagnosis={diagnosis}
              disabled={rowDisabled(index)}
              openSite={openSiteFor === key}
              onSiteClosed={() => {
                if (openSiteFor === key) onSiteOpenHandled();
              }}
              onUpdate={(updates) => onUpdate(index, updates)}
              onRemove={() => onRemove(index)}
            />
          );
        })}
      </Table>
    </div>
  );
}

/** A cell's field name, shown only when the row stacks and the header hides.
 *  Its id also names the cell's trigger, with the value: "Status Active". */
function StackedLabel({ id, children }: { id?: string; children: string }) {
  return (
    <span
      id={id}
      aria-hidden="true"
      className="mb-1 hidden text-xs font-medium text-muted-foreground @max-4xl:block"
    >
      {children}
    </span>
  );
}

const cellClassName = "align-top @max-4xl:block @max-4xl:p-0";

function DiagnosisTableRow({
  diagnosis,
  disabled,
  openSite,
  onSiteClosed,
  onUpdate,
  onRemove,
}: {
  diagnosis: DiagnosisRequest;
  disabled: boolean;
  openSite: boolean;
  onSiteClosed: () => void;
  onUpdate: (updates: Partial<DiagnosisRequest>) => void;
  onRemove: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [showNotes, setShowNotes] = useState(Boolean(diagnosis.note));
  // A new row mounts with its body site picker open; Esc or a pick closes it.
  const [siteOpen, setSiteOpen] = useState(openSite);
  const saved = !!diagnosis.id;
  const onset = onsetDate(diagnosis);

  return (
    <TableBody
      className={cn(
        "border-b last:border-b-0 @max-4xl:relative @max-4xl:block",
        disabled && "pointer-events-none opacity-40",
      )}
    >
      <TableRow className="border-0 @max-4xl:grid @max-4xl:grid-cols-2 @max-4xl:gap-3 @max-4xl:p-3">
        <TableCell
          className={cn(
            cellClassName,
            "whitespace-normal @max-4xl:col-span-full @max-4xl:pr-12",
          )}
        >
          <div className="flex min-w-0 flex-col items-start gap-1 py-1.5">
            <span className="font-medium wrap-anywhere">
              {diagnosis.code.display}
            </span>
            <Badge variant="secondary" size="sm">
              {t(`Diagnosis_${diagnosis.category}__title`)}
            </Badge>
          </div>
        </TableCell>

        <TableCell className={cn(cellClassName, "@max-4xl:col-span-full")}>
          <StackedLabel>{t("body_site")}</StackedLabel>
          <BodySiteSelect
            value={diagnosis.body_site}
            clearable={!saved}
            onChange={(body_site) => onUpdate({ body_site })}
            disabled={disabled}
            modal={false}
            open={siteOpen}
            onOpenChange={(open) => {
              setSiteOpen(open);
              if (!open) onSiteClosed();
            }}
          />
        </TableCell>

        <TableCell className={cellClassName}>
          <StackedLabel id={`${id}-status`}>{t("status")}</StackedLabel>
          <Select
            modal={false}
            value={diagnosis.clinical_status}
            onValueChange={(value: DiagnosisClinicalStatus) =>
              onUpdate({ clinical_status: value })
            }
            disabled={disabled}
          >
            <SelectTrigger
              className="w-full"
              aria-labelledby={`${id}-status ${id}-status-value`}
            >
              <SelectValue id={`${id}-status-value`} />
            </SelectTrigger>
            <SelectContent>
              {DIAGNOSIS_CLINICAL_STATUS.map((status) => (
                <SelectItem key={status} value={status} textValue={t(status)}>
                  <Indicator
                    variant="outlined"
                    tone={DIAGNOSIS_STATUS_TONE[status]}
                    className="self-center"
                  />
                  {t(status)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </TableCell>

        <TableCell className={cellClassName}>
          <StackedLabel>{t("onset")}</StackedLabel>
          {saved ? (
            // Saved onsets can't change, so this is text rather than a field.
            <p className="flex h-10 min-w-0 items-center gap-2 px-1 text-sm text-muted-foreground">
              <Lock aria-hidden="true" className="size-3.5 shrink-0" />
              <span className="truncate">
                {onset ? format(onset, ONSET_DATE_FORMAT) : "-"}
                <span className="sr-only">, {t("diagnosis_onset_locked")}</span>
              </span>
            </p>
          ) : (
            <CombinedDatePicker
              value={onset}
              onChange={(date) =>
                onUpdate({ onset: { onset_datetime: dateQueryString(date) } })
              }
              disabled={disabled}
              blockDate={(date) => date > new Date()}
              dateFormat={ONSET_DATE_FORMAT}
              buttonClassName="w-full justify-start font-normal"
            />
          )}
        </TableCell>

        <TableCell className={cellClassName}>
          <StackedLabel id={`${id}-severity`}>{t("severity")}</StackedLabel>
          <Select
            modal={false}
            value={diagnosis.severity ?? ""}
            onValueChange={(value: DiagnosisSeverity) =>
              onUpdate({ severity: value })
            }
            disabled={disabled}
          >
            <SelectTrigger
              className="w-full"
              aria-labelledby={`${id}-severity ${id}-severity-value`}
            >
              <SelectValue
                id={`${id}-severity-value`}
                placeholder={t("choose_severity")}
              />
            </SelectTrigger>
            <SelectContent>
              {DIAGNOSIS_SEVERITY_ORDER.map((severity) => (
                <SelectItem key={severity} value={severity}>
                  {t(severity)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </TableCell>

        <TableCell className={cellClassName}>
          <StackedLabel id={`${id}-verification`}>
            {t("verification")}
          </StackedLabel>
          <Select
            modal={false}
            value={diagnosis.verification_status}
            onValueChange={(value: DiagnosisVerificationStatus) =>
              onUpdate({ verification_status: value })
            }
            disabled={disabled}
          >
            <SelectTrigger
              className="w-full"
              aria-labelledby={`${id}-verification ${id}-verification-value`}
            >
              <SelectValue id={`${id}-verification-value`} />
            </SelectTrigger>
            <SelectContent>
              {DIAGNOSIS_VERIFICATION_STATUS.filter(
                (status) => saved || status !== "entered_in_error",
              ).map((status) => (
                <SelectItem key={status} value={status}>
                  {t(status)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </TableCell>

        <TableCell className="text-center align-top @max-4xl:absolute @max-4xl:top-2 @max-4xl:right-2 @max-4xl:p-0">
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                disabled={disabled}
                aria-label={t("actions")}
              >
                <EllipsisVertical aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => setShowNotes(!showNotes)}>
                <NotebookPen aria-hidden="true" />
                {showNotes
                  ? t("hide_notes")
                  : diagnosis.note
                    ? t("show_notes")
                    : t("add_notes")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onClick={onRemove}>
                <CircleMinus aria-hidden="true" />
                {t("remove_diagnosis")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </TableCell>
      </TableRow>

      {showNotes && (
        <TableRow className="border-0 @max-4xl:block @max-4xl:px-3 @max-4xl:pb-3">
          <TableCell
            colSpan={7}
            className="px-2 pt-0 pb-2 @max-4xl:block @max-4xl:p-0"
          >
            <Input
              type="text"
              aria-label={t("notes")}
              placeholder={t("additional_notes")}
              value={diagnosis.note || ""}
              onChange={(e) => onUpdate({ note: e.target.value })}
              disabled={disabled}
            />
          </TableCell>
        </TableRow>
      )}
    </TableBody>
  );
}
