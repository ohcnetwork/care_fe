import { Spinner } from "@/components/ui/spinner";
import { Command as CommandPrimitive } from "cmdk";
import { Plus, Star, XIcon } from "lucide-react";
import {
  useId,
  useLayoutEffect,
  useRef,
  type ComponentProps,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from "react";
import { Trans, useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import {
  drawerList,
  drawerListGroup,
  drawerListHeader,
  popoverList,
  popoverListAction,
  popoverListGroup,
  popoverListHeader,
  popoverListItem,
  popoverListItemWithAction,
  popoverListLabel,
} from "@/components/ui/popover-list-styles";

import ConfirmActionDialog from "@/components/Common/ConfirmActionDialog";
import { ValueSetVariantChooser } from "@/components/Questionnaire/ValueSetVariantChooser";

import useBreakpoints from "@/hooks/useBreakpoints";

import { useCurrentFacilitySilently } from "@/pages/Facility/utils/useCurrentFacility";
import {
  buildOtherCode,
  Code,
  CodeConceptMinimal,
  Designation,
  normalizeOtherCodeDisplay,
} from "@/types/base/code/code";

import {
  isStarShortcut,
  STAR_SHORTCUT_ARIA,
  STAR_SHORTCUT_KEYS,
} from "./starShortcut";
import { useValueSetPreferences } from "./useValueSetPreferences";
import { useValueSetSearchResults } from "./useValueSetSearchResults";

// Use codes for "fully specified name" variants that are too verbose to show as synonyms
const EXCLUDED_USE_CODES = new Set([
  "900000000000003001", // SNOMED Fully specified name
  "FullySpecifiedName", // LOINC Fully specified name
]);

function getSynonyms(option: CodeConceptMinimal): string[] {
  if (!option.designation?.length) return [];
  return option.designation
    .filter(
      (d: Designation) =>
        d.value &&
        d.value !== option.display &&
        // TO DO: If local language supported is added to loinc/snomed value set api,
        // we should switch this to use i18n.language
        (!d.language || d.language.startsWith("en")) &&
        (!d.use?.code || !EXCLUDED_USE_CODES.has(d.use.code)),
    )
    .map((d: Designation) => d.value!)
    .filter((v, i, arr) => arr.indexOf(v) === i);
}

// Score: 3 = startsWith, 2 = word boundary match, 1 = includes, 0 = no match
const score = (text: string, searchTerm: string) => {
  const t = text.toLowerCase();
  if (t.startsWith(searchTerm)) return 3;
  if (t.split(/\s+/).some((word) => word.startsWith(searchTerm))) return 2;
  if (t.includes(searchTerm)) return 1;
  return 0;
};

function getBestMatchDisplay(
  option: CodeConceptMinimal,
  search: string,
): { primary: string; secondary: string | null } {
  if (!search) return { primary: option.display, secondary: null };

  const s = search.toLowerCase();
  const canonical = option.display;
  const synonyms = getSynonyms(option);

  let bestTerm = canonical;
  let bestScore = score(canonical, s);

  for (const syn of synonyms) {
    const synScore = score(syn, s);
    if (synScore > bestScore) {
      bestScore = synScore;
      bestTerm = syn;
    }
  }

  return {
    primary: bestTerm,
    secondary: bestTerm !== canonical ? canonical : null,
  };
}

interface Props {
  system: string;
  /** Pins the lookup to one exact valueset, bypassing slug resolution. */
  valuesetId?: string;
  onSelect: (value: Code) => void;
  count?: number;
  searchPostFix?: string;
  showCode?: boolean;
  search: string;
  onSearchChange: (value: string) => void;
  title?: string;
  /**
   * Shown in a drawer: a close button beside the title, to leave without
   * picking, not only by swiping the drawer down.
   */
  onClose?: () => void;
  /**
   * The picker's value: listed first, under Selected, with a check, so a
   * single choice shows what it holds. Not listed again below.
   */
  selected?: Code | null;
  placeholder?: string;
  inputRef?: Ref<HTMLInputElement>;
  /** Ctrl+D (⌘D) stars the highlighted option, with a footer hint, where the
   *  user can star. On by default; pass false where the key means something
   *  else. */
  starShortcut?: boolean;
  /** Codes already chosen, marked "Already added". Picking one still calls
   *  `onSelect`, so the caller decides what a repeat pick does. */
  addedCodes?: ReadonlySet<string>;
  /** The footer's hint for Enter, an i18n key with a `<keys/>` component.
   *  The footer shows when this or `starShortcut` is set. */
  enterHintKey?: string;
  /** Caps the desktop list at 16rem instead of 24rem, for pickers opened
   *  from a table cell, where a shorter popover fits below its field. */
  compactList?: boolean;
  /** An action at the end of the footer, after the keyboard hints (Clear,
   *  say). On mobile, where there are no hints, it sits alone in the footer. */
  footerAction?: ReactNode;
  /** False holds every request, e.g. while a search field's list is closed.
   *  Defaults to true. */
  active?: boolean;
  /** Desktop combobox: the search input lives apart from the list, e.g. in
   *  the page with the list in a popover anchored to it. Both stay inside
   *  this Command, so the arrow keys and Enter in the input drive the list. */
  split?: {
    /** Places the search input: a bare input bound to the list, for a field
     *  of the caller's to frame. */
    renderInput: (input: ReactNode) => ReactNode;
    /** Places the list and its footer. */
    renderBody: (body: ReactNode) => ReactNode;
    inputProps?: Omit<
      ComponentProps<typeof CommandPrimitive.Input>,
      "value" | "onValueChange" | "ref"
    >;
  };
  /**
   * Offer what the user typed as an option, saved under the "other" code with
   * the typed text as its display, for terms the valueset does not have.
   */
  allowOther?: boolean;
}

interface ItemProps {
  option: CodeConceptMinimal;
  isFavourite: boolean;
  onFavourite: () => void;
  disableFavourite?: boolean;
  onSelect: () => void;
  showCode: boolean;
  search: string;
  added: boolean;
  /** The picker's value: ends in a check. */
  checked?: boolean;
}

const Item = ({
  option,
  onFavourite,
  disableFavourite = false,
  onSelect,
  isFavourite,
  showCode,
  search,
  added,
  checked = false,
}: ItemProps) => {
  const { t } = useTranslation();
  const id = useId();
  const { primary, secondary } = getBestMatchDisplay(option, search);
  // Named by its label alone, so finding an option by name doesn't depend on
  // whether its code or "Already added" shows; those describe it instead.
  const labelIds = [`${id}-name`, secondary && `${id}-secondary`];
  const descriptionIds = [
    showCode && `${id}-code`,
    added && `${id}-added`,
    checked && `${id}-checked`,
  ];

  return (
    // As the medicine picker's rows: the star sits at the end of its row,
    // inside the row's highlight, not beside it.
    <div className="relative hidden items-center has-[[data-slot=command-item]]:flex">
      <CommandItem
        value={`${option.display} ${option.code}`}
        data-code={option.code}
        onSelect={onSelect}
        aria-labelledby={labelIds.filter(Boolean).join(" ")}
        aria-describedby={descriptionIds.filter(Boolean).join(" ") || undefined}
        data-checked={checked || undefined}
        // CommandItem ends in a check, shown for the picker's value only;
        // hidden otherwise, it would leave a gap after the badge.
        className={cn(
          popoverListItem,
          popoverListItemWithAction,
          "min-w-0 flex-1 cursor-pointer",
          checked
            ? "bg-primary/5 [&>svg:last-child]:size-5 [&>svg:last-child]:text-primary"
            : "[&>svg:last-child]:hidden",
        )}
      >
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span id={`${id}-name`} className="font-medium">
            {primary}
          </span>
          {secondary && (
            <span
              id={`${id}-secondary`}
              className="text-xs text-muted-foreground"
            >
              {secondary}
            </span>
          )}
          {showCode && (
            <span
              id={`${id}-code`}
              className="font-mono text-xs text-muted-foreground"
            >
              {option.code}
            </span>
          )}
        </span>
        {checked && (
          <span id={`${id}-checked`} className="sr-only">
            {t("selected")}
          </span>
        )}
        {added && (
          <Badge
            id={`${id}-added`}
            variant="secondary"
            size="sm"
            className="shrink-0"
          >
            {t("already_added")}
          </Badge>
        )}
      </CommandItem>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={t(
          isFavourite ? "remove_from_favorites" : "add_to_favorites",
        )}
        aria-pressed={isFavourite}
        disabled={disableFavourite}
        // A click stars it without taking focus from the search field.
        onPointerDown={(e) => e.preventDefault()}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onFavourite();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") e.stopPropagation();
        }}
        className={cn(
          popoverListAction,
          "text-muted-foreground hover:text-foreground",
        )}
      >
        <Star className={cn(isFavourite && "fill-current text-warning-500")} />
      </Button>
    </div>
  );
};

/** A group's name. */
function GroupLabel({ children }: { children: string }) {
  return <div className={popoverListLabel}>{children}</div>;
}

export default function ValueSetSearchContent({
  system,
  valuesetId: pinnedValuesetId,
  onSelect,
  count = 10,
  searchPostFix = "",
  showCode = false,
  search,
  onSearchChange,
  placeholder,
  title,
  onClose,
  selected,
  inputRef,
  starShortcut = true,
  addedCodes,
  enterHintKey,
  compactList = false,
  footerAction,
  active = true,
  split,
  allowOther = false,
}: Props) {
  const { t } = useTranslation();
  const isMobile = useBreakpoints({ default: true, sm: false });

  // Outside a facility route this is undefined, and the backend falls back to
  // instance-level valuesets.
  const { facilityId } = useCurrentFacilitySilently();

  const { searchQuery, resolveQuery, valuesetId } = useValueSetSearchResults({
    system,
    pinnedValuesetId,
    facilityId,
    count,
    search,
    searchPostFix,
    enabled: active,
  });

  const {
    favouritesQuery,
    recentsQuery,
    addFavouriteMutation,
    removeFavouriteMutation,
    addRecentMutation,
    canMutatePreferences,
    itemToRemove,
    setItemToRemove,
  } = useValueSetPreferences({
    system,
    pinnedValuesetId,
    facilityId,
    valuesetId,
    enabled: active,
  });

  const searchResults = searchQuery.data?.results || [];
  const searchLower = search.toLowerCase();
  const matchesSearch = (option: CodeConceptMinimal) =>
    option.display?.toLowerCase().includes(searchLower) ||
    option.code?.toLowerCase().includes(searchLower);
  const favouriteCodes = new Set(favouritesQuery.data?.map(({ code }) => code));

  // One list in groups: the picker's value, starred, recently used, then
  // the value set's results. An option shows once, in the first group it
  // belongs to. The value stays on top while the search still finds it.
  const chosen =
    selected?.code &&
    (!search || matchesSearch({ ...selected, designation: [] }))
      ? { ...selected, designation: [] }
      : undefined;
  const favourites = (favouritesQuery.data ?? []).filter(
    (option) => matchesSearch(option) && option.code !== chosen?.code,
  );
  const seenCodes = new Set([
    ...favourites.map(({ code }) => code),
    ...(chosen ? [chosen.code] : []),
  ]);
  const takeUnseen = (options: CodeConceptMinimal[]) =>
    options.filter((option) => {
      if (seenCodes.has(option.code)) return false;
      seenCodes.add(option.code);
      return true;
    });
  const recents = takeUnseen(
    search.length >= 3
      ? (recentsQuery.data ?? []).filter(matchesSearch)
      : (recentsQuery.data ?? []),
  );
  const results = searchQuery.isFetching ? [] : takeUnseen(searchResults);
  const resultsWithRecents = [...recents, ...results];
  const handleFavourite = (option: CodeConceptMinimal) => {
    if (!canMutatePreferences) return;
    if (favouriteCodes.has(option.code)) setItemToRemove(option);
    else addFavouriteMutation.mutate(option);
  };
  const listRef = useRef<HTMLDivElement>(null);
  // Ctrl+D (⌘D) stars the highlighted option, never Shift+Enter: Enter
  // picks. Only where the user can star: the hint says so too.
  const canStar = starShortcut && canMutatePreferences;
  const handleStarShortcut = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!canStar || !isStarShortcut(event)) return;
    // Not the browser's bookmark.
    event.preventDefault();
    // The list, not the Command: split, it renders in a popover's portal,
    // outside the Command's own DOM.
    const code = listRef.current?.querySelector<HTMLElement>(
      '[data-slot="command-item"][data-selected="true"]',
    )?.dataset.code;
    const option = [
      ...(chosen ? [chosen] : []),
      ...(favouritesQuery.data ?? []),
      ...resultsWithRecents,
    ].find((candidate) => candidate.code === code);
    if (option) handleFavourite(option);
  };
  const handleSelect = (option: CodeConceptMinimal, matchSearch: boolean) => {
    const display = matchSearch
      ? getBestMatchDisplay(option, search).primary
      : option.display;
    onSelect({
      code: option.code,
      display: display || option.display || "",
      system: option.system || "",
    });
    if (canMutatePreferences) addRecentMutation.mutate(option);
  };

  // The typed text is not offered while it names a listed concept, so a
  // clinician who types a term in full still picks the coded one.
  const otherText = allowOther ? normalizeOtherCodeDisplay(search) : "";
  const otherTextLower = otherText.toLowerCase();
  const otherTextIsListed = [
    ...(chosen ? [chosen] : []),
    ...favourites,
    ...resultsWithRecents,
  ].some(
    (option) =>
      option.display?.toLowerCase() === otherTextLower ||
      getSynonyms(option).some((s) => s.toLowerCase() === otherTextLower),
  );
  const showOtherOption =
    !!otherText && !searchQuery.isFetching && !otherTextIsListed;
  // Not added to recents: every typed term shares the same code.
  const handleSelectOther = () => onSelect(buildOtherCode(otherText));

  const itemProps = (option: CodeConceptMinimal) => ({
    option,
    showCode,
    search,
    added: !!addedCodes?.has(option.code),
    disableFavourite: !canMutatePreferences,
    onFavourite: () => handleFavourite(option),
    isFavourite: favouriteCodes.has(option.code),
  });
  // In a drawer, a group's border spans the drawer.
  const groupClassName = isMobile ? drawerListGroup : popoverListGroup;
  const groups = [
    chosen && (
      <CommandGroup
        key="selected"
        className={groupClassName}
        data-testid="valueset-selected"
      >
        <GroupLabel>{t("selected")}</GroupLabel>
        <Item
          {...itemProps(chosen)}
          checked
          onSelect={() => handleSelect(chosen, false)}
        />
      </CommandGroup>
    ),
    favourites.length > 0 && (
      <CommandGroup
        key="starred"
        className={groupClassName}
        data-testid="valueset-starred"
      >
        <GroupLabel>{t("starred")}</GroupLabel>
        {favourites.map((option) => (
          <Item
            key={option.code}
            {...itemProps(option)}
            onSelect={() => handleSelect(option, false)}
          />
        ))}
      </CommandGroup>
    ),
    recents.length > 0 && (
      <CommandGroup
        key="recent"
        className={groupClassName}
        data-testid="valueset-search-results"
      >
        <GroupLabel>{t("recently_used")}</GroupLabel>
        {recents.map((option) => (
          <Item
            key={option.code}
            {...itemProps(option)}
            onSelect={() => handleSelect(option, true)}
          />
        ))}
      </CommandGroup>
    ),
    searchQuery.isFetching ? (
      <div
        key="searching"
        role="status"
        className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground"
      >
        <Spinner className="size-4 animate-spin" />
        {t("searching")}
      </div>
    ) : (
      results.length > 0 && (
        <CommandGroup
          key="results"
          className={groupClassName}
          data-testid="valueset-search-results"
        >
          <GroupLabel>{t("results")}</GroupLabel>
          {results.map((option) => (
            <Item
              key={option.code}
              {...itemProps(option)}
              onSelect={() => handleSelect(option, true)}
            />
          ))}
        </CommandGroup>
      )
    ),
  ].filter(Boolean);
  const otherOption = showOtherOption && (
    // Pinned to the bottom of the list, so it stays in reach however many
    // results come back.
    <CommandGroup
      key="other"
      className={cn(groupClassName, "sticky bottom-0 z-10 bg-popover")}
    >
      <CommandItem
        value={`other-code:${otherText}`}
        onSelect={handleSelectOther}
        className={cn(popoverListItem, "cursor-pointer items-start")}
      >
        <Plus className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="font-medium break-words">
            {t("use_entered_value", { value: otherText })}
          </span>
          <span className="text-xs text-muted-foreground">
            {t("use_entered_value_description")}
          </span>
        </span>
      </CommandItem>
    </CommandGroup>
  );

  const showFooter = !isMobile && (canStar || !!enterHintKey);

  // While the picker is open the desktop list keeps its tallest height:
  // shrinking with fewer results would let the popover flip above, below or
  // beside its field as you type. The list also grows inside cmdk, without
  // a render here, so it is watched. Each opening mounts this afresh (a
  // split list mounts with its popover, so `active` reruns this then).
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list || isMobile || !active) return;
    let tallest = 0;
    const hold = () => {
      const height = list.offsetHeight;
      if (height <= tallest) return;
      tallest = height;
      list.style.minHeight = `${height}px`;
    };
    hold();
    const observer = new ResizeObserver(hold);
    observer.observe(list);
    // Less room (a smaller window) starts the hold again from what fits, so
    // every option can still scroll into view.
    const release = () => {
      tallest = 0;
      list.style.minHeight = "";
      hold();
    };
    window.addEventListener("resize", release);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", release);
    };
  }, [isMobile, active]);

  const body = (
    <>
      <CommandList
        ref={listRef}
        className={cn(
          popoverList,
          isMobile && drawerList,
          // As tall as its options, up to 24rem (16rem compact), and less
          // when the popover has less room (it is capped at the space left
          // on screen).
          isMobile
            ? "min-h-0 flex-1"
            : cn("min-h-0", compactList ? "max-h-64" : "max-h-96"),
        )}
      >
        {/* Not CommandEmpty: that stays hidden while the typed option is
            listed. */}
        {!searchQuery.isFetching && !groups.length && (
          <p className="p-4 text-sm text-gray-500">{t("no_results_found")}</p>
        )}
        {/* Each group after the first starts with a border. */}
        {groups}
        {otherOption}
      </CommandList>

      {(showFooter || footerAction) && (
        <div className="flex items-center gap-2 border-t px-3 py-2">
          {showFooter && (
            <p className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
              <Trans
                i18nKey={enterHintKey ?? "valueset_enter_hint"}
                components={{ keys: <Kbd>{t("key_enter")}</Kbd> }}
              />
              {canStar && (
                <>
                  <span aria-hidden="true">·</span>
                  <Trans
                    i18nKey="valueset_star_shortcut_hint"
                    components={{
                      keys: (
                        <KbdGroup>
                          {STAR_SHORTCUT_KEYS.map((key) => (
                            <Kbd key={key}>{key}</Kbd>
                          ))}
                        </KbdGroup>
                      ),
                    }}
                  />
                </>
              )}
            </p>
          )}
          {footerAction && (
            <div className="ms-auto shrink-0">{footerAction}</div>
          )}
        </div>
      )}

      {/* Slug-addressed pickers inside a facility may have more than one
          candidate set (the instance one, a facility override); the user's
          pick is saved server-side and applies to every read of the slug. */}
      {!pinnedValuesetId && facilityId && system && (
        <ValueSetVariantChooser
          slug={system}
          facilityId={facilityId}
          current={resolveQuery.data?.valueset}
        />
      )}
    </>
  );

  return (
    <>
      <Command
        // Names the search field; its placeholder alone would not.
        label={placeholder}
        filter={() => 1}
        onKeyDown={handleStarShortcut}
        // Split, the Command only holds the input in the page: no surface.
        className={cn("min-h-0", split && "overflow-visible bg-transparent")}
      >
        {split ? (
          <>
            {split.renderInput(
              <CommandPrimitive.Input
                ref={inputRef}
                placeholder={placeholder}
                value={search}
                onValueChange={onSearchChange}
                aria-keyshortcuts={canStar ? STAR_SHORTCUT_ARIA : undefined}
                {...split.inputProps}
                className={cn(
                  // Bare: the field around it draws the border and focus ring.
                  // text-sm overrides the forms plugin's 1rem on text inputs.
                  // Touch screens keep 16px: iOS Safari zooms into a smaller
                  // field on focus (an iPhone in landscape is past md).
                  "h-full min-w-0 flex-1 border-0 bg-transparent p-0 text-sm pointer-coarse:text-base shadow-none ring-0 outline-none placeholder:text-placeholder-foreground focus:border-0 focus:shadow-none focus:ring-0 disabled:cursor-not-allowed",
                  split.inputProps?.className,
                )}
              />,
            )}
            {split.renderBody(body)}
          </>
        ) : (
          <>
            {(title || onClose) && (
              <div
                className={cn(
                  "flex border-b border-border md:hidden",
                  drawerListHeader,
                )}
              >
                <h3 className="min-w-0 flex-1 text-base font-semibold">
                  {title}
                </h3>
                {onClose && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={t("close")}
                    onClick={onClose}
                  >
                    <XIcon aria-hidden="true" />
                  </Button>
                )}
              </div>
            )}
            <div className={popoverListHeader}>
              <CommandInput
                wrapperClassName="p-0 md:p-0"
                ref={inputRef}
                placeholder={placeholder}
                onValueChange={onSearchChange}
                value={search}
                autoFocus={!isMobile}
                aria-keyshortcuts={canStar ? STAR_SHORTCUT_ARIA : undefined}
              />
            </div>
            {body}
          </>
        )}
      </Command>

      {/* Individual Item Removal Confirmation */}
      <ConfirmActionDialog
        open={!!itemToRemove}
        onOpenChange={(open) => {
          if (!open) {
            setItemToRemove(null);
          }
        }}
        title={t("are_you_sure")}
        description={t("are_you_sure_want_to_clear_favourite", {
          name: itemToRemove?.display,
        })}
        confirmText={t("confirm")}
        cancelText={t("cancel")}
        variant="destructive"
        disabled={removeFavouriteMutation.isPending}
        onConfirm={() => {
          if (itemToRemove) {
            removeFavouriteMutation.mutate(itemToRemove);
          }
        }}
      />
    </>
  );
}
