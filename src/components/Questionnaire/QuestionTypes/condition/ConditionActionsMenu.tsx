import { Ban, CircleMinus, Ellipsis } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

interface ConditionActionsMenuProps {
  /** The record is on the server, so it can't be removed, only marked. */
  saved: boolean;
  enteredInError: boolean;
  disabled?: boolean;
  label: string;
  /** The remove action's label, e.g. "Remove Diagnosis". */
  removeLabel: string;
  onMarkInError: () => void;
  onRemove: () => void;
  /** The button's size: larger in the mobile card's top bar. */
  size?: "icon" | "icon-lg";
}

/**
 * A diagnosis or symptom row's ⋯ menu, on the desktop table and on the
 * mobile card: Mark as entered in error for a saved record, Remove for a
 * new one. A saved record already marked has nothing left to do here; its
 * Verification field can take the mark back.
 */
export function ConditionActionsMenu({
  saved,
  enteredInError,
  disabled,
  label,
  removeLabel,
  onMarkInError,
  onRemove,
  size = "icon",
}: ConditionActionsMenuProps) {
  const { t } = useTranslation();
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size={size}
          disabled={disabled || (saved && enteredInError)}
          aria-label={label}
        >
          <Ellipsis aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {saved ? (
          <DropdownMenuItem variant="destructive" onClick={onMarkInError}>
            <Ban aria-hidden="true" />
            {t("mark_as_entered_in_error")}
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem variant="destructive" onClick={onRemove}>
            <CircleMinus aria-hidden="true" />
            {removeLabel}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
