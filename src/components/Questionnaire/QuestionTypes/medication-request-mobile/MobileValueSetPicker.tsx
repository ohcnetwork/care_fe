import { Search } from "lucide-react";
import { ReactNode, useId, useState } from "react";
import { useTranslation } from "react-i18next";

import { Checkbox } from "@/components/ui/checkbox";
import { DrawerBody } from "@/components/ui/drawer";
import { FieldLegend, FieldSet } from "@/components/ui/field";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import { Item, ItemContent, ItemTitle } from "@/components/ui/item";
import { Spinner } from "@/components/ui/spinner";

import { useValueSetPreferences } from "@/components/Questionnaire/useValueSetPreferences";
import { useValueSetSearchResults } from "@/components/Questionnaire/useValueSetSearchResults";

import { useCurrentFacilitySilently } from "@/pages/Facility/utils/useCurrentFacility";
import { Code, CodeConceptMinimal } from "@/types/base/code/code";

import { MobileOptionList } from "./MobileOptionList";

interface MobileValueSetPickerProps {
  system: string;
  /** One code (radio rows) or several (checkbox rows). */
  mode: "single" | "multi";
  selected: Code[];
  onPick: (code: Code) => void;
  /** Multi only: untick a code. */
  onUnpick?: (code: Code) => void;
  searchLabel: string;
  count?: number;
  /** Shown above the list, under the search field. */
  children?: ReactNode;
}

interface Group {
  heading: string;
  codes: Code[];
}

const toCode = (option: CodeConceptMinimal): Code => ({
  code: option.code,
  display: option.display ?? "",
  system: option.system ?? "",
});

/**
 * A value set to pick from in a drawer: a search field, then what is picked,
 * the starred and recent codes, and the search results. Same requests as the
 * desktop ValueSetSelect.
 */
export function MobileValueSetPicker({
  system,
  mode,
  selected,
  onPick,
  onUnpick,
  searchLabel,
  count = 10,
  children,
}: MobileValueSetPickerProps) {
  const { t } = useTranslation();
  const searchId = useId();
  const [search, setSearch] = useState("");
  const { facilityId } = useCurrentFacilitySilently();
  const { searchQuery, valuesetId } = useValueSetSearchResults({
    system,
    facilityId,
    count,
    search,
    searchPostFix: "",
  });
  const {
    favouritesQuery,
    recentsQuery,
    addRecentMutation,
    canMutatePreferences,
  } = useValueSetPreferences({ system, facilityId, valuesetId });

  const searchLower = search.trim().toLowerCase();
  const matches = (option: CodeConceptMinimal) =>
    !searchLower ||
    option.display?.toLowerCase().includes(searchLower) ||
    option.code?.toLowerCase().includes(searchLower);

  const seen = new Set(selected.map((code) => code.code));
  const take = (options: CodeConceptMinimal[] = []) =>
    options.filter(matches).flatMap((option) => {
      if (seen.has(option.code)) return [];
      seen.add(option.code);
      return [toCode(option)];
    });
  const groups: Group[] = [
    { heading: t("selected"), codes: selected },
    { heading: t("starred"), codes: take(favouritesQuery.data) },
    { heading: t("recently_used"), codes: take(recentsQuery.data) },
    {
      heading: t("results"),
      codes: take(searchQuery.data?.results),
    },
  ].filter((group) => group.codes.length > 0);

  const pick = (code: Code) => {
    onPick(code);
    const option = [
      ...(searchQuery.data?.results ?? []),
      ...(recentsQuery.data ?? []),
      ...(favouritesQuery.data ?? []),
    ].find((entry) => entry.code === code.code);
    if (option && canMutatePreferences) addRecentMutation.mutate(option);
  };

  const listed = groups.some((group) => group.heading !== t("selected"));

  return (
    <>
      <div className="mx-auto w-full max-w-lg px-4 pb-2">
        <InputGroup>
          <InputGroupAddon>
            <Search aria-hidden="true" />
          </InputGroupAddon>
          <InputGroupInput
            id={searchId}
            type="search"
            enterKeyHint="search"
            aria-label={searchLabel}
            placeholder={searchLabel}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </InputGroup>
      </div>
      <DrawerBody className="flex flex-col gap-4 pt-0">
        {children}
        {groups.map((group) =>
          mode === "single" ? (
            <MobileOptionList
              key={group.heading}
              label={group.heading}
              showLabel
              value={selected[0]?.code}
              options={group.codes.map((code) => ({
                value: code.code,
                label: code.display,
              }))}
              onSelect={(value) => {
                const code = group.codes.find((entry) => entry.code === value);
                if (code) pick(code);
              }}
            />
          ) : (
            <FieldSet key={group.heading} className="gap-0">
              <FieldLegend variant="label">{group.heading}</FieldLegend>
              <div className="flex flex-col gap-0.5">
                {group.codes.map((code) => {
                  const checked = selected.some(
                    (entry) => entry.code === code.code,
                  );
                  return (
                    <Item
                      key={code.code}
                      asChild
                      size="sm"
                      className="min-h-12 flex-nowrap active:bg-muted"
                    >
                      <label>
                        <Checkbox
                          checked={checked}
                          onCheckedChange={(next) =>
                            next ? pick(code) : onUnpick?.(code)
                          }
                        />
                        <ItemContent className="min-w-0">
                          <ItemTitle className="line-clamp-none">
                            {code.display}
                          </ItemTitle>
                        </ItemContent>
                      </label>
                    </Item>
                  );
                })}
              </div>
            </FieldSet>
          ),
        )}
        {searchQuery.isFetching && !listed && (
          <p
            role="status"
            className="text-muted-foreground flex items-center justify-center gap-2 py-6 text-sm"
          >
            <Spinner aria-hidden="true" />
            {t("searching")}
          </p>
        )}
        {searchQuery.isError && !searchQuery.isFetching && (
          <p role="alert" className="text-destructive py-6 text-center text-sm">
            {t("something_went_wrong")}
          </p>
        )}
        {!searchQuery.isFetching && !searchQuery.isError && !listed && (
          <p
            role="status"
            className="text-muted-foreground py-6 text-center text-sm"
          >
            {t("no_results_found")}
          </p>
        )}
      </DrawerBody>
    </>
  );
}
