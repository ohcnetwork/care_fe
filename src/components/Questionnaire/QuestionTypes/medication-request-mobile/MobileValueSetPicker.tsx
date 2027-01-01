import { Search, Star } from "lucide-react";
import { ReactNode, useId, useState } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DrawerBody } from "@/components/ui/drawer";
import { FieldLegend, FieldSet } from "@/components/ui/field";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import { Item, ItemContent, ItemTitle } from "@/components/ui/item";
import {
  drawerList,
  drawerListGroup,
  drawerListRow,
  popoverListLabel,
} from "@/components/ui/popover-list-styles";
import { Spinner } from "@/components/ui/spinner";

import ConfirmActionDialog from "@/components/Common/ConfirmActionDialog";

import { useValueSetPreferences } from "@/components/Questionnaire/useValueSetPreferences";
import { useValueSetSearchResults } from "@/components/Questionnaire/useValueSetSearchResults";
import { ValueSetVariantChooser } from "@/components/Questionnaire/ValueSetVariantChooser";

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
  const { searchQuery, resolveQuery, valuesetId } = useValueSetSearchResults({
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
    addFavouriteMutation,
    removeFavouriteMutation,
    itemToRemove,
    setItemToRemove,
    canMutatePreferences,
  } = useValueSetPreferences({ system, facilityId, valuesetId });
  const starredCodes = new Set(favouritesQuery.data?.map(({ code }) => code));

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

  /** The value set's own entry for a code, as the preferences keep it. */
  const optionOf = (code: Code) =>
    [
      ...(searchQuery.data?.results ?? []),
      ...(recentsQuery.data ?? []),
      ...(favouritesQuery.data ?? []),
    ].find((entry) => entry.code === code.code);

  const pick = (code: Code) => {
    onPick(code);
    if (!canMutatePreferences) return;
    addRecentMutation.mutate(optionOf(code) ?? { ...code, designation: [] });
  };

  /** Stars or unstars a code, apart from picking it; unstarring asks first,
   *  as on desktop. */
  const starButton = (code: Code) => {
    if (!canMutatePreferences) return undefined;
    const starred = starredCodes.has(code.code);
    const option = optionOf(code) ?? { ...code, designation: [] };
    return (
      <Button
        type="button"
        variant="ghost"
        size="icon-lg"
        aria-label={`${starred ? t("unstar") : t("star")}: ${code.display}`}
        aria-pressed={starred}
        onClick={() =>
          starred
            ? setItemToRemove(option)
            : addFavouriteMutation.mutate(option)
        }
      >
        <Star
          aria-hidden="true"
          className={cn("size-5", starred && "fill-current text-warning-500")}
        />
      </Button>
    );
  };

  const listed = groups.some((group) => group.heading !== t("selected"));

  return (
    <>
      <div className="mx-auto w-full max-w-lg px-2 pb-2">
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
      <DrawerBody className={cn(drawerList, "flex flex-col pt-0")}>
        {children}
        {groups.map((group) => (
          // Each group after the first starts with a border across the
          // drawer.
          <div key={group.heading} className={drawerListGroup}>
            {mode === "single" ? (
              <MobileOptionList
                label={group.heading}
                showLabel
                value={selected[0]?.code}
                options={group.codes.map((code) => ({
                  value: code.code,
                  label: code.display,
                  action: starButton(code),
                }))}
                onSelect={(value) => {
                  const code = group.codes.find(
                    (entry) => entry.code === value,
                  );
                  if (code) pick(code);
                }}
              />
            ) : (
              <FieldSet className="gap-0">
                <FieldLegend
                  variant="label"
                  className={cn(
                    popoverListLabel,
                    "mb-0 data-[variant=label]:text-xs",
                  )}
                >
                  {group.heading}
                </FieldLegend>
                <div className="flex flex-col gap-0.5">
                  {group.codes.map((code) => {
                    const checked = selected.some(
                      (entry) => entry.code === code.code,
                    );
                    const star = starButton(code);
                    return (
                      <div key={code.code} className="relative">
                        <Item
                          asChild
                          size="sm"
                          className={cn(
                            drawerListRow,
                            "flex-nowrap active:bg-muted",
                            star && "pe-14",
                          )}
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
                        {star && (
                          <div className="absolute end-1 top-1/2 -translate-y-1/2">
                            {star}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </FieldSet>
            )}
          </div>
        ))}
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
        {/* A facility can override the value set; the pick is saved
            server-side, as on desktop. */}
        {facilityId && system && (
          <ValueSetVariantChooser
            slug={system}
            facilityId={facilityId}
            current={resolveQuery.data?.valueset}
          />
        )}
      </DrawerBody>
      <ConfirmActionDialog
        open={!!itemToRemove}
        onOpenChange={(open) => !open && setItemToRemove(null)}
        title={t("are_you_sure")}
        description={t("are_you_sure_want_to_clear_favourite", {
          name: itemToRemove?.display,
        })}
        confirmText={t("confirm")}
        cancelText={t("cancel")}
        variant="destructive"
        disabled={removeFavouriteMutation.isPending}
        onConfirm={() => {
          if (itemToRemove) removeFavouriteMutation.mutate(itemToRemove);
        }}
      />
    </>
  );
}
