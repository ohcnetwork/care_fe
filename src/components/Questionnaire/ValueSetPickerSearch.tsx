import { useState, type ComponentProps } from "react";

import ValueSetSearchContent from "@/components/Questionnaire/ValueSetSearchContent";

type ValueSetPickerSearchProps = Omit<
  ComponentProps<typeof ValueSetSearchContent>,
  "search" | "onSearchChange"
> & {
  /** The text the search starts with each time the picker opens. */
  initialSearch?: string;
};

/** A picker opening owns a fresh search; closing it discards that search. */
export function ValueSetPickerSearch({
  initialSearch = "",
  ...props
}: ValueSetPickerSearchProps) {
  const [search, setSearch] = useState(initialSearch);
  return (
    <ValueSetSearchContent
      {...props}
      search={search}
      onSearchChange={setSearch}
    />
  );
}
