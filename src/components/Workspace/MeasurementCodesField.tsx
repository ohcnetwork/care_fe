import { X } from "lucide-react";
import { useId } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

import ValueSetSelect from "@/components/Questionnaire/ValueSetSelect";

import type { Code } from "@/types/base/code/code";

/** Alias codes a measurement can have. */
export const MAX_MEASUREMENT_CODES = 5;

const sameCode = (a: Code, b: Code) =>
  a.system === b.system && a.code === b.code;

interface MeasurementCodesFieldProps {
  value: Code[];
  onChange: (codes: Code[]) => void;
  disabled?: boolean;
}

/** The codes that record a measurement; readings of all of them count as one. */
export function MeasurementCodesField({
  value,
  onChange,
  disabled = false,
}: MeasurementCodesFieldProps) {
  const { t } = useTranslation();
  const id = useId();
  const atLimit = value.length >= MAX_MEASUREMENT_CODES;
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-xs font-medium">
        {t("workspace_measurement_codes")}
      </Label>
      {value.length > 0 && (
        <ul
          aria-label={t("workspace_measurement_codes")}
          className="flex flex-wrap gap-1.5"
        >
          {value.map((code) => (
            <li
              key={`${code.system}|${code.code}`}
              className="flex items-center gap-1 rounded-md border border-primary-200 bg-primary-50 py-0.5 pr-0.5 pl-2 text-xs font-medium text-primary-900"
            >
              <span className="max-w-48 truncate" title={code.code}>
                {code.display}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                disabled={disabled || value.length === 1}
                aria-label={t("workspace_measurement_remove_code", {
                  name: code.display,
                })}
                onClick={() =>
                  onChange(value.filter((item) => !sameCode(item, code)))
                }
                className="size-5 text-primary-700 hover:bg-primary-100 hover:text-primary-900"
              >
                <X className="size-3" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <ValueSetSelect
        id={id}
        system="system-observation"
        placeholder={t("workspace_measurement_add_code")}
        onSelect={(code) => {
          if (!atLimit && !value.some((item) => sameCode(item, code)))
            onChange([...value, code]);
        }}
        disabled={disabled || atLimit}
        showCode
        className="w-full"
      />
      <p className="text-xs leading-5 text-soft-foreground">
        {t("workspace_measurement_codes_hint", {
          maximum: MAX_MEASUREMENT_CODES,
        })}
      </p>
    </div>
  );
}
