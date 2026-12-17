import { Search as SearchIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { Button } from "@/components/ui/button";

import ValueSetSelect from "@/components/Questionnaire/ValueSetSelect";

import { Code, isOtherCode } from "@/types/base/code/code";

interface AssignCodeButtonProps {
  system: string;
  /** Shown only while this is a typed-in term. */
  code: Code;
  onSelect: (code: Code) => void;
  disabled?: boolean;
  className?: string;
  /** Always open the search in a drawer, as pickers inside a drawer do. */
  drawerOnly?: boolean;
  size?: "xs" | "sm" | "lg";
}

/**
 * Searches the value set again, starting from the typed-in term, so the
 * clinician can swap it for a coded one.
 */
export function AssignCodeButton({
  system,
  code,
  onSelect,
  disabled,
  className,
  drawerOnly,
  size = "xs",
}: AssignCodeButtonProps) {
  const { t } = useTranslation();
  if (!isOtherCode(code)) return null;
  return (
    <ValueSetSelect
      system={system}
      initialSearch={code.display}
      onSelect={onSelect}
      placeholder={t("search")}
      title={t("assign_code")}
      drawerOnly={drawerOnly}
      trigger={
        <Button
          type="button"
          variant="tertiary"
          size={size}
          disabled={disabled}
          className={cn("shrink-0", className)}
        >
          <SearchIcon aria-hidden="true" data-icon="inline-start" />
          {t("assign_code")}
        </Button>
      }
    />
  );
}
