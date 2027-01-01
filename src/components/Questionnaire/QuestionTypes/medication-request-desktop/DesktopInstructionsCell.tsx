import { Star } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Combobox,
  ComboboxCollection,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxGroup,
  ComboboxInput,
  ComboboxItem,
  ComboboxLabel,
  ComboboxList,
  ComboboxTrigger,
} from "@/components/ui/combobox";
import { FilterChoiceMark } from "@/components/ui/multi-filter/filterChoiceMark";
import FilterFooter from "@/components/ui/multi-filter/filterFooter";

import {
  isStarShortcut,
  STAR_SHORTCUT_ARIA,
} from "@/components/Questionnaire/starShortcut";
import { useValueSetPreferences } from "@/components/Questionnaire/useValueSetPreferences";
import { useValueSetSearchResults } from "@/components/Questionnaire/useValueSetSearchResults";

import { useCurrentFacilitySilently } from "@/pages/Facility/utils/useCurrentFacility";
import { Code, CodeConceptMinimal } from "@/types/base/code/code";

const SYSTEM = "system-additional-instruction";

interface InstructionGroup {
  value: string;
  heading: string;
  items: string[];
}

const toCode = (option: CodeConceptMinimal): Code => ({
  code: option.code,
  display: option.display ?? "",
  system: option.system ?? "",
});

const titleOf = (code: Code) => code.display || code.code;

interface DesktopInstructionsCellProps {
  value: Code[];
  /** Names the field, with the medicine (and its step). */
  label: string;
  /**
   * The row is active: every instruction shows, wrapping. Otherwise the cell
   * keeps one line, the first instruction and a count of the others.
   */
  expanded: boolean;
  readOnly?: boolean;
  disabled?: boolean;
  onChange: (next: Code[]) => void;
}

/**
 * The additional instructions of a dose, as the CareUI template picks them: a
 * field of badges that opens a search over the starred, the recently used and
 * all instructions. Ctrl+D (⌘D) stars the highlighted one.
 */
export function DesktopInstructionsCell({
  value,
  label,
  expanded,
  readOnly,
  disabled,
  onChange,
}: DesktopInstructionsCellProps) {
  const { t } = useTranslation();
  const { facilityId } = useCurrentFacilitySilently();
  const [open, setOpen] = useState(false);
  // Open, or still animating closed: the list keeps what it shows till gone.
  const [shown, setShown] = useState(false);
  const [search, setSearch] = useState("");
  // What was picked when the list opened: it heads the list, under Selected.
  // Taken then, not live, so a row ticked or unticked stays under the pointer.
  const [pinned, setPinned] = useState<Code[]>([]);
  const [announcement, setAnnouncement] = useState("");
  // The value set is only asked for while the list is on screen.
  const system = open || shown ? SYSTEM : "";
  const trimmed = search.trim();
  const lower = trimmed.toLowerCase();

  const { searchQuery, valuesetId } = useValueSetSearchResults({
    system,
    facilityId,
    count: 20,
    search: trimmed,
    searchPostFix: "",
  });
  const {
    favouritesQuery,
    recentsQuery,
    addFavouriteMutation,
    removeFavouriteMutation,
    addRecentMutation,
    canMutatePreferences,
  } = useValueSetPreferences({ system, facilityId, valuesetId });

  const favourites = favouritesQuery.data ?? [];
  const recents = recentsQuery.data ?? [];
  const results = searchQuery.data?.results ?? [];
  const known = [...favourites, ...recents, ...results];
  const starredCodes = new Set(favourites.map((option) => option.code));

  // Every code the list can show, picked ones first.
  const codes = new Map<string, Code>();
  [...value, ...pinned].forEach(
    (code) => codes.has(code.code) || codes.set(code.code, code),
  );
  known.forEach(
    (option) =>
      codes.has(option.code) || codes.set(option.code, toCode(option)),
  );

  const matches = (code: { code: string; display?: string }) =>
    !lower ||
    !!code.display?.toLowerCase().includes(lower) ||
    code.code.toLowerCase().includes(lower);
  const selectedItems = pinned.filter(matches).map((code) => code.code);
  const pinnedCodes = new Set(pinned.map((code) => code.code));
  const starredItems = favourites
    .filter((option) => !pinnedCodes.has(option.code) && matches(option))
    .map((option) => option.code);
  const recentItems = recents
    .filter(
      (option) =>
        !pinnedCodes.has(option.code) &&
        !starredCodes.has(option.code) &&
        matches(option),
    )
    .map((option) => option.code);
  const listed = new Set([...pinnedCodes, ...starredItems, ...recentItems]);
  // In the results' order, so a row ticked here stays where it is; a pick no
  // longer in the results (the search changed) follows them.
  const restItems = [
    ...new Set([
      ...results.map((option) => option.code),
      ...value.filter(matches).map((code) => code.code),
    ]),
  ].filter((code) => !listed.has(code));

  const groups: InstructionGroup[] = [
    { value: "selected", heading: t("selected"), items: selectedItems },
    { value: "starred", heading: t("starred"), items: starredItems },
    {
      value: "recent",
      heading: t("recently_used_items"),
      items: recentItems,
    },
    { value: "all", heading: t("all_instructions"), items: restItems },
  ].filter((group) => group.items.length > 0);

  const toggleStar = (code: string) => {
    const entry = codes.get(code);
    if (!canMutatePreferences || !entry) return;
    const starred = starredCodes.has(code);
    const option = known.find((item) => item.code === code) ?? {
      ...entry,
      display: entry.display ?? "",
      designation: [],
    };
    (starred ? removeFavouriteMutation : addFavouriteMutation).mutate(option);
    setAnnouncement(
      t(starred ? "medication_unstarred" : "medication_starred", {
        name: titleOf(entry),
      }),
    );
  };

  const summary = value.map(titleOf).join(", ");

  if (readOnly) {
    return value.length ? (
      <div className="flex min-w-0 flex-wrap gap-1 py-1.5">
        {value.map((code) => (
          <Badge
            key={code.code}
            variant="pink"
            size="sm"
            className="max-w-full min-w-0 shrink"
          >
            <span className="truncate">{titleOf(code)}</span>
          </Badge>
        ))}
      </div>
    ) : (
      <span className="text-muted-foreground text-sm">
        {t("no_instructions_selected")}
      </span>
    );
  }

  return (
    <Combobox
      multiple
      items={groups}
      filter={null}
      autoHighlight={!!trimmed}
      loopFocus={false}
      value={value.map((code) => code.code)}
      onValueChange={(next: string[]) => {
        const added = next.filter(
          (code) => !value.some((entry) => entry.code === code),
        );
        if (canMutatePreferences) {
          added.forEach((code) => {
            const option = known.find((item) => item.code === code);
            if (option) addRecentMutation.mutate(option);
          });
        }
        onChange(
          next.flatMap((code) => {
            const entry = codes.get(code);
            return entry ? [entry] : [];
          }),
        );
      }}
      inputValue={search}
      onInputValueChange={setSearch}
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setShown(true);
          setPinned(value);
        }
      }}
      // Clearing the search or the results while the list animates closed
      // would flash "No instructions found": wait until it is gone.
      onOpenChangeComplete={(next) => {
        if (next) return;
        setShown(false);
        setSearch("");
      }}
      disabled={disabled}
    >
      <ComboboxTrigger
        aria-label={`${label}: ${summary || t("select_instructions")}`}
        className={cn(
          "w-full min-w-0",
          expanded &&
            value.length > 0 &&
            "h-auto min-h-12 py-1.5 md:h-auto md:min-h-10",
        )}
      >
        <span
          className={cn(
            "flex min-w-0 flex-1 items-center gap-1.5",
            expanded && "flex-wrap gap-1",
            !value.length && "text-placeholder-foreground",
          )}
        >
          {value.length === 0 ? (
            <span className="min-w-0 truncate">{t("select_instructions")}</span>
          ) : (
            (expanded ? value : value.slice(0, 1)).map((code) => (
              <Badge
                key={code.code}
                variant="pink"
                size="sm"
                className="max-w-full min-w-0 shrink"
              >
                <span className="truncate">{titleOf(code)}</span>
              </Badge>
            ))
          )}
          {!expanded && value.length > 1 && (
            <Badge variant="neutral" size="sm" className="shrink-0">
              +{value.length - 1}
            </Badge>
          )}
        </span>
      </ComboboxTrigger>
      <ComboboxContent className="flex min-w-80 flex-col">
        {/* As the frequency list: a full-size search box, inset. */}
        <div className="border-b border-gray-100 p-2 shadow-xs">
          <ComboboxInput
            showTrigger={false}
            aria-label={t("search_instructions")}
            aria-keyshortcuts={
              canMutatePreferences ? STAR_SHORTCUT_ARIA : undefined
            }
            placeholder={t("select_additional_instructions")}
            onKeyDown={(event) => {
              // Ctrl+D (⌘D) stars the highlighted instruction.
              if (!canMutatePreferences || !isStarShortcut(event)) return;
              event.preventDefault();
              event.stopPropagation();
              const optionId = event.currentTarget.getAttribute(
                "aria-activedescendant",
              );
              const code = optionId
                ? document.getElementById(optionId)?.dataset.instructionCode
                : undefined;
              if (code) toggleStar(code);
            }}
          />
        </div>
        <ComboboxEmpty>
          {searchQuery.isFetching
            ? t("searching")
            : searchQuery.isError
              ? t("something_went_wrong")
              : t("no_instructions_found")}
        </ComboboxEmpty>
        <ComboboxList showScrollbar className="min-h-0 flex-1">
          {(group: InstructionGroup) => (
            <ComboboxGroup key={group.value} items={group.items}>
              {/* Flush left with the rows' checkboxes. */}
              <ComboboxLabel className="py-2 pr-2 pl-2.5 text-xs font-medium md:pl-2">
                {group.heading}
              </ComboboxLabel>
              <ComboboxCollection>
                {(code: string) => {
                  const entry = codes.get(code);
                  if (!entry) return null;
                  const starred = starredCodes.has(code);
                  return (
                    <div key={code} className="relative flex items-center">
                      {/* The default CareUI checkbox (20px), as the Tags and
                          Encounter Status lists, whose rows these match: more
                          than one can be picked. It stands for the tick, which hides; the star
                          owns the end. The row's highlight recolours what is
                          in it: the box's tick stays white. */}
                      <ComboboxItem
                        value={code}
                        data-instruction-code={code}
                        className="min-h-11 flex-1 pr-12 pl-2.5 md:min-h-10 md:pl-2 [&_[data-slot=checkbox]_*]:text-primary-foreground! [&>span:last-child:not(:first-child)]:hidden"
                      >
                        <FilterChoiceMark
                          multiple
                          checked={value.some((picked) => picked.code === code)}
                        />
                        {titleOf(entry)}
                      </ComboboxItem>
                      {canMutatePreferences && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`${starred ? t("unstar") : t("star")}: ${titleOf(entry)}`}
                          aria-pressed={starred}
                          className="absolute end-1"
                          onPointerDown={(event) => event.preventDefault()}
                          onClick={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            toggleStar(code);
                          }}
                        >
                          <Star
                            aria-hidden="true"
                            className={cn(
                              "size-4",
                              starred && "fill-current text-warning-500",
                            )}
                          />
                        </Button>
                      )}
                    </div>
                  );
                }}
              </ComboboxCollection>
            </ComboboxGroup>
          )}
        </ComboboxList>
        <FilterFooter
          multiple
          selectedCount={value.length}
          onClear={() => onChange([])}
          onDone={() => setOpen(false)}
        />
        <div className="sr-only" role="status" aria-live="polite">
          {announcement}
        </div>
      </ComboboxContent>
    </Combobox>
  );
}
