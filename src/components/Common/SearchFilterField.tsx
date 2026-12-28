import { ListFilter, Search } from "lucide-react";
import { type ReactNode } from "react";

import { Indicator } from "@/components/ui/indicator";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
} from "@/components/ui/input-group";
import { Separator } from "@/components/ui/separator";

/**
 * A picker's search field, as the medication search: the search icon, the
 * input (an `InputGroupInput`, or a cmdk input rendered as one), and an
 * optional filter button inside the field's end with a dot while a filter is
 * on. One line, so the on-screen keyboard leaves room for the results.
 */
export function SearchFilterField({
  children,
  filter,
  className,
}: {
  children: ReactNode;
  filter?: {
    /** The button's name, with the active filter when there is one. */
    label: string;
    active: boolean;
    onOpen: () => void;
  };
  className?: string;
}) {
  return (
    <InputGroup className={className}>
      <InputGroupAddon>
        <Search aria-hidden="true" />
      </InputGroupAddon>
      {children}
      {filter && (
        <InputGroupAddon align="inline-end">
          <Separator
            orientation="vertical"
            className="h-6 data-vertical:self-center"
          />
          <InputGroupButton
            size="icon-sm"
            className="relative"
            aria-label={filter.label}
            aria-haspopup="dialog"
            onClick={filter.onOpen}
          >
            <ListFilter aria-hidden="true" />
            {filter.active && (
              <Indicator
                variant="filled"
                tone="primary"
                size="sm"
                className="absolute end-2.5 top-2.5"
              />
            )}
          </InputGroupButton>
        </InputGroupAddon>
      )}
    </InputGroup>
  );
}
