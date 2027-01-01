import { Plus } from "lucide-react";

import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";

interface MobileAddBarProps {
  placeholder: string;
  disabled?: boolean;
  /** Opens the search; a typed character starts the query. */
  onActivate: () => void;
}

/**
 * The closed "Add medication" bar: CareUI's search field with a plus. A tap
 * opens the search drawer, whose own field takes the focus and the typing.
 */
export function MobileAddBar({
  placeholder,
  disabled,
  onActivate,
}: MobileAddBarProps) {
  return (
    <InputGroup
      data-disabled={disabled || undefined}
      // A tap anywhere on the bar, the plus included, opens the search.
      className="border-primary cursor-pointer"
      onClick={disabled ? undefined : onActivate}
    >
      <InputGroupAddon className="text-primary">
        <Plus aria-hidden="true" />
      </InputGroupAddon>
      <InputGroupInput
        readOnly
        disabled={disabled}
        aria-haspopup="dialog"
        aria-label={placeholder}
        placeholder={placeholder}
        className="cursor-pointer"
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            onActivate();
          }
        }}
      />
    </InputGroup>
  );
}
