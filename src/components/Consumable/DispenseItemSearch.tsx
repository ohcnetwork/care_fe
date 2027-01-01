import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Command as CommandPrimitive } from "cmdk";
import { formatDate } from "date-fns";
import {
  Check,
  ChevronLeft,
  Folder,
  ListFilter,
  RotateCw,
  Search,
  Star,
  X,
} from "lucide-react";
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Trans, useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Drawer,
  DrawerBody,
  DrawerContent,
  DrawerTitle,
} from "@/components/ui/drawer";
import { InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@/components/ui/popover";
import {
  drawerList,
  drawerListGroup,
  popoverList,
  popoverListAction,
  popoverListGroup,
  popoverListHeader,
  popoverListItem,
  popoverListItemWithAction,
  popoverListLabel,
} from "@/components/ui/popover-list-styles";
import { Spinner } from "@/components/ui/spinner";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

import { OptionList } from "@/components/Common/OptionList";
import { PickerHeader } from "@/components/Common/PickerHeader";
import { SearchFilterField } from "@/components/Common/SearchFilterField";
import {
  AddConditionField,
  AddConditionTrigger,
} from "@/components/Questionnaire/QuestionTypes/condition/AddConditionTrigger";
import {
  STAR_SHORTCUT_ARIA,
  STAR_SHORTCUT_KEYS,
  isStarShortcut,
} from "@/components/Questionnaire/starShortcut";

import useBreakpoints from "@/hooks/useBreakpoints";

import { ResourceCategoryResourceType } from "@/types/base/resourceCategory/resourceCategory";
import resourceCategoryApi from "@/types/base/resourceCategory/resourceCategoryApi";
import {
  ProductKnowledgeBase,
  ProductKnowledgeStatus,
} from "@/types/inventory/productKnowledge/productKnowledge";
import productKnowledgeApi from "@/types/inventory/productKnowledge/productKnowledgeApi";
import { isPositive } from "@/Utils/decimal";
import mutate from "@/Utils/request/mutate";
import query from "@/Utils/request/query";

import {
  ADD_ITEM_SHORTCUT_ARIA,
  ADD_ITEM_SHORTCUT_KEYS,
} from "@/components/Common/addItemShortcut";
import {
  dispenseInventoryQuery,
  formatQuantity,
  summarizeStock,
} from "./dispenseStock";

interface Props {
  facilityId: string;
  locationId: string;
  /** Product knowledge ids already in the dispense. */
  addedIds: ReadonlySet<string>;
  onAdd: (productKnowledge: ProductKnowledgeBase) => void;
  /** Desktop: open the list on mount (nothing is added yet). */
  autoOpen?: boolean;
  /** Mobile: show the search in place instead of an add button that opens it. */
  inline?: boolean;
  disabled?: boolean;
  /** Desktop: the field, for the drawer to return focus to it. */
  searchRef?: React.RefObject<HTMLInputElement | null>;
}

/**
 * The dispense's add field, which is also its search: starred and recent
 * products first, each with its stock at this location. A product out of
 * stock here can't be picked. On desktop the list opens under the field; on
 * mobile the field opens a drawer.
 */
/** The favourites endpoint is the paginated list, filtered, though typed as
 *  an array; the cache is shared with ResourceDefinitionCategoryPicker. */
function favoriteItems(
  response: ProductKnowledgeBase[] | { results?: ProductKnowledgeBase[] },
) {
  return Array.isArray(response) ? response : (response.results ?? []);
}

export function DispenseItemSearch(props: Props) {
  const isMobile = useBreakpoints({ default: true, md: false });
  if (!isMobile) return <InlineSearch {...props} />;
  if (props.inline) {
    return (
      <SearchContent
        facilityId={props.facilityId}
        locationId={props.locationId}
        addedIds={props.addedIds}
        onAdd={props.onAdd}
        isMobile
        autoFocus={false}
      />
    );
  }
  return <MobileSearch {...props} />;
}

function MobileSearch({ disabled, onAdd, ...props }: Props) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <Drawer open={open} onOpenChange={setOpen}>
      <AddConditionTrigger
        label={t("add_item")}
        aria-label={t("add_item")}
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen(true)}
      />
      <DrawerContent height="fixed">
        <DrawerTitle className="sr-only">{t("add_item")}</DrawerTitle>
        <SearchContent
          {...props}
          isMobile
          onAdd={(productKnowledge) => {
            onAdd(productKnowledge);
            setOpen(false);
          }}
        />
      </DrawerContent>
    </Drawer>
  );
}

/** As ValueSetSelect's InlineSearch: the field is the search, the list a
 *  popover under it, and focus stays in the field. */
function InlineSearch({
  autoOpen = false,
  disabled,
  onAdd,
  searchRef,
  ...props
}: Props) {
  const [open, setOpen] = useState(autoOpen && !disabled);
  const ownRef = useRef<HTMLInputElement>(null);
  const inputRef = searchRef ?? ownRef;
  const fieldRef = useRef<HTMLDivElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    inputRef.current?.setAttribute("aria-expanded", String(open));
  }, [open]);

  // The list is open and ready, so the field takes focus to type or arrow through it.
  useEffect(() => {
    if (!autoOpen || disabled) return;
    const frame = requestAnimationFrame(() =>
      inputRef.current?.focus({ preventScroll: true }),
    );
    return () => cancelAnimationFrame(frame);
  }, [autoOpen, disabled]);

  const within = (target: EventTarget | null) =>
    target instanceof Node &&
    (!!fieldRef.current?.contains(target) ||
      !!popupRef.current?.contains(target));

  return (
    <Popover open={open} onOpenChange={setOpen} modal={false}>
      <SearchContent
        {...props}
        inputRef={inputRef}
        onAdd={(productKnowledge) => {
          onAdd(productKnowledge);
          setOpen(false);
          inputRef.current?.focus({ preventScroll: true });
        }}
        onSearchChange={() => setOpen(true)}
        split={{
          inputProps: {
            disabled,
            onClick: () => setOpen(true),
            onKeyDown: (event) => {
              if (!open && event.key === "ArrowDown") {
                event.preventDefault();
                setOpen(true);
              }
              // Escape closes the list only, not the drawer around it.
              if (open && event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                setOpen(false);
              }
            },
            onBlur: (event) => {
              if (!within(event.relatedTarget)) setOpen(false);
            },
          },
          renderInput: (input, { filtered, start, end }) => (
            <PopoverAnchor ref={fieldRef}>
              <AddConditionField icon={filtered ? Search : undefined}>
                {start}
                {input}
                {end}
              </AddConditionField>
            </PopoverAnchor>
          ),
          renderBody: (body) => (
            <PopoverContent
              ref={popupRef}
              className="max-h-(--available-height) w-(--anchor-width) max-w-2xl min-w-96 gap-0 overflow-clip p-0"
              align="start"
              initialFocus={false}
              finalFocus={false}
              onInteractOutside={(event) => {
                const original = event.detail.originalEvent;
                if (
                  within(original.target) ||
                  (original instanceof FocusEvent &&
                    within(original.relatedTarget))
                ) {
                  event.preventDefault();
                }
              }}
              onMouseDown={(event) => {
                if (!(event.target as HTMLElement).closest("button")) {
                  event.preventDefault();
                }
              }}
            >
              {body}
            </PopoverContent>
          ),
        }}
      />
    </Popover>
  );
}

const resourceType = ResourceCategoryResourceType.product_knowledge;
const ALL_CATEGORIES = "__all__";

function SearchContent({
  facilityId,
  locationId,
  addedIds,
  onAdd,
  onSearchChange,
  inputRef,
  split,
  isMobile = false,
  autoFocus = true,
}: Omit<Props, "autoOpen" | "inline" | "disabled"> & {
  onSearchChange?: (search: string) => void;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  isMobile?: boolean;
  /** Whether a drawer that opens with this search focuses it. */
  autoFocus?: boolean;
  split?: {
    inputProps: React.ComponentProps<typeof CommandPrimitive.Input>;
    renderInput: (
      input: ReactNode,
      field: { filtered: boolean; start: ReactNode; end: ReactNode },
    ) => ReactNode;
    renderBody: (body: ReactNode) => ReactNode;
  };
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<string>();
  const [filtersOpen, setFiltersOpen] = useState(false);
  // Desktop, as the medication search: "/" (or the filter button) lists the
  // categories in the popup instead of the items.
  const [browsing, setBrowsing] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const searchLower = search.trim().toLowerCase();

  const favouritesKey = ["favorites", resourceType, facilityId];
  const recentsKey = ["recent", resourceType, facilityId];
  const { data: favourites = [] } = useQuery({
    queryKey: favouritesKey,
    queryFn: query(productKnowledgeApi.listFavorites, {
      queryParams: { facility: facilityId, favorite_list: "favorites" },
    }),
    select: favoriteItems,
  });
  const { data: recents = [] } = useQuery({
    queryKey: recentsKey,
    queryFn: query(productKnowledgeApi.listFavorites, {
      queryParams: { facility: facilityId, favorite_list: "recent" },
    }),
    select: favoriteItems,
  });
  // Categories narrow the search; they are never the first screen.
  const { data: categoryResponse } = useQuery({
    queryKey: ["resourceCategories", facilityId, resourceType, "root"],
    queryFn: query(resourceCategoryApi.list, {
      pathParams: { facilityId },
      queryParams: { resource_type: resourceType, parent: "", limit: 50 },
    }),
  });
  const categories = categoryResponse?.results ?? [];
  const searchQuery = useQuery({
    queryKey: [
      "product_knowledge",
      "dispense",
      facilityId,
      searchLower,
      category,
    ],
    queryFn: query.debounced(productKnowledgeApi.listProductKnowledge, {
      queryParams: {
        facility: facilityId,
        status: ProductKnowledgeStatus.active,
        alternate_names: searchLower || undefined,
        category,
        limit: 20,
      },
    }),
    enabled: !browsing && (!!searchLower || !!category),
  });

  const favouriteMutation = useMutation({
    mutationFn: ({ slug, starred }: { slug: string; starred: boolean }) =>
      mutate(
        starred
          ? productKnowledgeApi.removeFavorite
          : productKnowledgeApi.addFavorite,
        { pathParams: { slug }, queryParams: { facility: facilityId } },
      )({ favorite_list: "favorites" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: favouritesKey }),
  });
  const recentMutation = useMutation({
    mutationFn: (slug: string) =>
      mutate(productKnowledgeApi.addFavorite, {
        pathParams: { slug },
        queryParams: { facility: facilityId },
      })({ favorite_list: "recent" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: recentsKey }),
  });

  // One list in groups; a product shows once, in the first group it fits.
  // Starred and recent are filtered here, by any of a product's names as the
  // server searches; the server's results already match.
  const matches = (item: ProductKnowledgeBase) =>
    !searchLower ||
    [item.name, ...(item.names ?? []).map(({ name }) => name)].some((name) =>
      name.toLowerCase().includes(searchLower),
    );
  const seen = new Set<string>();
  const takeUnseen = (items: ProductKnowledgeBase[]) =>
    items.filter((item) => {
      if (seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    });
  const starredItems = category ? [] : takeUnseen(favourites.filter(matches));
  const recentItems = category ? [] : takeUnseen(recents.filter(matches));
  const results =
    (searchLower || category) && !searchQuery.isFetching
      ? takeUnseen(searchQuery.data?.results ?? [])
      : [];
  const starredIds = new Set(favourites.map(({ id }) => id));

  const toggleStar = (item: ProductKnowledgeBase) =>
    favouriteMutation.mutate({
      slug: item.slug,
      starred: starredIds.has(item.id),
    });

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (isMobile || !isStarShortcut(event)) return;
    event.preventDefault();
    const id = listRef.current?.querySelector<HTMLElement>(
      '[data-slot="command-item"][data-selected="true"]',
    )?.dataset.id;
    const item = [...starredItems, ...recentItems, ...results].find(
      (candidate) => candidate.id === id,
    );
    if (item) toggleStar(item);
  };

  const handleSearch = (value: string) => {
    setSearch(value);
    onSearchChange?.(value);
    if (isMobile) return;
    // "/" on its own lists the categories; inside a name it's just a "/".
    if (value === "/" && !browsing) setBrowsing(true);
    if (browsing && !value.startsWith("/")) setBrowsing(false);
  };

  const focusInput = () =>
    requestAnimationFrame(() =>
      inputRef?.current?.focus({ preventScroll: true }),
    );
  const openFilters = () => {
    setBrowsing(true);
    setSearch("/");
    onSearchChange?.("/");
    focusInput();
  };
  const closeFilters = () => {
    setBrowsing(false);
    handleSearch("");
  };
  const pickFilter = (slug: string) => {
    setCategory(slug);
    setBrowsing(false);
    handleSearch("");
  };
  const removeFilter = () => {
    setCategory(undefined);
    handleSearch("");
    focusInput();
  };
  const clearAll = () => {
    setCategory(undefined);
    setBrowsing(false);
    handleSearch("");
    focusInput();
  };
  const filterSearch = search.replace(/^\/+/, "").trim().toLowerCase();
  const browsedCategories = categories.filter(
    ({ title }) => !filterSearch || title.toLowerCase().includes(filterSearch),
  );

  const onFieldKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const value = event.currentTarget.value;
    // Escape while choosing a category goes back to the items.
    if (event.key === "Escape" && browsing) {
      event.preventDefault();
      event.stopPropagation();
      closeFilters();
      return;
    }
    // Backspace on an empty field (or the "/") takes the filter off.
    if (
      (event.key === "Backspace" || event.key === "Delete") &&
      (value === "" || value === "/")
    ) {
      if (browsing) {
        event.preventDefault();
        closeFilters();
      } else if (category) {
        event.preventDefault();
        removeFilter();
      }
    }
  };

  const groupClassName = isMobile ? drawerListGroup : popoverListGroup;
  const group = (label: string, items: ProductKnowledgeBase[]) =>
    items.length > 0 && (
      <CommandGroup key={label} className={groupClassName}>
        <div className={popoverListLabel}>{label}</div>
        {items.map((item) => (
          <ItemRow
            key={item.id}
            item={item}
            facilityId={facilityId}
            locationId={locationId}
            added={addedIds.has(item.id)}
            starred={starredIds.has(item.id)}
            onStar={() => toggleStar(item)}
            onSelect={() => {
              onAdd(item);
              setSearch("");
              recentMutation.mutate(item.slug);
            }}
          />
        ))}
      </CommandGroup>
    );

  const categoryTitle = categories.find(({ slug }) => slug === category)?.title;
  const filterLabel = categoryTitle
    ? `${t("filter_by_category")}: ${categoryTitle}`
    : t("filter_by_category");
  const pickCategory = (value: string) => {
    setCategory(value === ALL_CATEGORIES ? undefined : value);
    setFiltersOpen(false);
  };
  // Mobile, as the medication search: the filter is a button inside the
  // field, so the keyboard leaves room for results, and it opens the
  // categories in a drawer on top.
  const mobileHeader = (
    <>
      <div className="shrink-0 px-2 pt-1 pb-2">
        <SearchFilterField
          filter={
            categories.length > 0
              ? {
                  label: filterLabel,
                  active: !!category,
                  onOpen: () => setFiltersOpen(true),
                }
              : undefined
          }
        >
          <CommandPrimitive.Input
            ref={inputRef}
            value={search}
            onValueChange={handleSearch}
            asChild
          >
            <InputGroupInput
              data-slot="command-input"
              data-autofocus={autoFocus ? undefined : "false"}
              type="search"
              enterKeyHint="search"
              placeholder={
                categoryTitle
                  ? t("search_in_category", { category: categoryTitle })
                  : t("dispense_search_items")
              }
              aria-label={t("dispense_search_items")}
            />
          </CommandPrimitive.Input>
        </SearchFilterField>
      </div>
      {categoryTitle && (
        <div className="flex shrink-0 items-center gap-2 ps-4 pe-2 pb-1">
          <Badge variant="primary" size="lg" className="max-w-full min-w-0">
            <ListFilter data-icon="inline-start" aria-hidden="true" />
            <span className="truncate">
              <span className="sr-only">{t("filter_by_category")}: </span>
              {categoryTitle}
            </span>
          </Badge>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="ms-auto shrink-0"
            aria-label={t("clear_filters")}
            onClick={() => setCategory(undefined)}
          >
            {t("clear")}
          </Button>
        </div>
      )}
      <Drawer open={filtersOpen} onOpenChange={setFiltersOpen}>
        <DrawerContent height="child">
          <PickerHeader
            title={t("filter_by_category")}
            description={t("dispense_filter_by_category_description")}
          />
          <DrawerBody className={drawerList}>
            <OptionList
              value={category ?? ALL_CATEGORIES}
              options={[
                { value: ALL_CATEGORIES, label: t("all_categories") },
                ...categories.map(({ slug, title }) => ({
                  value: slug,
                  label: title,
                })),
              ]}
              onPick={pickCategory}
            />
          </DrawerBody>
        </DrawerContent>
      </Drawer>
    </>
  );

  // Desktop, as the medication search: the picked category is a chip in the
  // field, and the field's end clears it or lists the categories.
  const keepFocus = (event: React.PointerEvent) => event.preventDefault();
  const fieldStart = categoryTitle && (
    <Badge
      variant="success"
      className="max-w-40 shrink-0"
      onKeyDown={(event) => {
        if (
          (event.key === "Backspace" || event.key === "Delete") &&
          event.target instanceof HTMLButtonElement
        ) {
          event.preventDefault();
          event.stopPropagation();
          removeFilter();
        }
      }}
      onClose={(event) => {
        event.stopPropagation();
        removeFilter();
      }}
    >
      <span className="truncate">
        <span className="sr-only">{t("filter_by_category")}: </span>
        {categoryTitle}
      </span>
    </Badge>
  );
  const fieldEnd = (
    <span className="-me-1 flex shrink-0 items-center gap-0.5">
      {/* The drawer's key to come back here; aria-keyshortcuts says it too. */}
      {split && !search && !category && (
        <KbdGroup aria-hidden="true" className="me-1">
          {ADD_ITEM_SHORTCUT_KEYS.map((key) => (
            <Kbd key={key}>{key}</Kbd>
          ))}
        </KbdGroup>
      )}
      {(!!search || !!category) && (
        <InputGroupButton
          variant="ghost"
          size="xs"
          aria-label={t("clear_all_filters")}
          onPointerDown={keepFocus}
          onClick={(event) => {
            event.stopPropagation();
            clearAll();
          }}
        >
          <X aria-hidden="true" />
          {t("clear")}
        </InputGroupButton>
      )}
      {categories.length > 0 && (
        <Tooltip>
          <TooltipTrigger asChild>
            <InputGroupButton
              variant="ghost"
              size="icon-xs"
              aria-label={t("filter_by_category")}
              aria-expanded={browsing}
              onPointerDown={keepFocus}
              onClick={(event) => {
                event.stopPropagation();
                if (browsing) closeFilters();
                else openFilters();
              }}
            >
              <ListFilter aria-hidden="true" />
            </InputGroupButton>
          </TooltipTrigger>
          <TooltipContent>{t("filter_by_category")}</TooltipContent>
        </Tooltip>
      )}
    </span>
  );

  /** The popup's header while filtering: a back button and where it leads. */
  const backHeader = (label: string, title: string, onBack: () => void) => (
    <div className="flex shrink-0 items-center gap-1.5 border-b p-1 text-sm font-medium">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={label}
        onPointerDown={keepFocus}
        onClick={(event) => {
          event.stopPropagation();
          onBack();
          focusInput();
        }}
      >
        <ChevronLeft aria-hidden="true" />
      </Button>
      <span className="truncate">{title}</span>
    </div>
  );
  const categoryFilter =
    !isMobile &&
    (browsing
      ? backHeader(t("back"), t("filter_by_category"), closeFilters)
      : categoryTitle && backHeader(t("back"), categoryTitle, removeFilter));

  const categoryList = (
    <CommandList ref={listRef} className={cn(popoverList, "max-h-96 min-h-0")}>
      <CommandEmpty>
        <p className="p-4 text-sm text-muted-foreground">
          {t("no_categories_found_for", { term: filterSearch })}
        </p>
      </CommandEmpty>
      <CommandGroup className={popoverListGroup}>
        {browsedCategories.map(({ slug, title }) => (
          <CommandItem
            key={slug}
            value={`category:${slug}`}
            onSelect={() => pickFilter(slug)}
            className={cn(popoverListItem, "cursor-pointer gap-3")}
          >
            <Folder aria-hidden="true" className="text-muted-foreground" />
            <span className="min-w-0 flex-1 wrap-anywhere">{title}</span>
            {category === slug && <Check aria-hidden="true" />}
          </CommandItem>
        ))}
      </CommandGroup>
    </CommandList>
  );

  const body = (
    <>
      {categoryFilter}
      {browsing && categoryList}
      {!browsing && (
        <CommandList
          ref={listRef}
          className={cn(
            popoverList,
            isMobile ? cn(drawerList, "min-h-0 flex-1") : "max-h-96 min-h-0",
          )}
        >
          {searchQuery.isFetching ? (
            <div
              role="status"
              className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground"
            >
              <Spinner className="size-4" />
              {t("searching")}
            </div>
          ) : (
            <CommandEmpty>
              <p className="p-4 text-sm text-muted-foreground">
                {searchLower || category
                  ? t("no_results_found")
                  : t("type_to_search")}
              </p>
            </CommandEmpty>
          )}
          {group(t("starred"), starredItems)}
          {group(t("recently_used"), recentItems)}
          {group((isMobile && categoryTitle) || t("results"), results)}
        </CommandList>
      )}
      {!isMobile && !browsing && (
        <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 border-t px-3 py-2 text-xs text-muted-foreground">
          <Trans
            i18nKey="condition_add_enter_hint"
            components={{ keys: <Kbd>{t("key_enter")}</Kbd> }}
          />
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
        </p>
      )}
    </>
  );

  return (
    <Command
      label={t("add_item")}
      shouldFilter={false}
      onKeyDown={handleKeyDown}
      className={cn("min-h-0", split && "overflow-visible bg-transparent")}
    >
      {split ? (
        <>
          {split.renderInput(
            <CommandPrimitive.Input
              ref={inputRef}
              placeholder={
                browsing
                  ? t("search_categories")
                  : categoryTitle
                    ? t("search_in_category", { category: categoryTitle })
                    : t("dispense_search_or_filter")
              }
              value={search}
              onValueChange={handleSearch}
              aria-keyshortcuts={`${STAR_SHORTCUT_ARIA} ${ADD_ITEM_SHORTCUT_ARIA}`}
              {...split.inputProps}
              onKeyDown={(event) => {
                onFieldKeyDown(event);
                if (!event.defaultPrevented) {
                  split.inputProps.onKeyDown?.(event);
                }
              }}
              className="h-full min-w-0 flex-1 border-0 bg-transparent p-0 text-sm shadow-none ring-0 outline-none placeholder:text-placeholder-foreground focus:border-0 focus:shadow-none focus:ring-0 disabled:cursor-not-allowed pointer-coarse:text-base"
            />,
            { filtered: !!category, start: fieldStart, end: fieldEnd },
          )}
          {split.renderBody(body)}
        </>
      ) : (
        <>
          {isMobile ? (
            mobileHeader
          ) : (
            <div className={popoverListHeader}>
              <CommandInput
                wrapperClassName="p-0 md:p-0"
                ref={inputRef}
                placeholder={t("dispense_search_items")}
                value={search}
                onValueChange={handleSearch}
                enterKeyHint="search"
              />
            </div>
          )}
          {body}
        </>
      )}
    </Command>
  );
}

/** A product with its stock here: "12 available · Exp 08/27", or out of
 *  stock (not pickable). */
function ItemRow({
  item,
  facilityId,
  locationId,
  added,
  starred,
  onStar,
  onSelect,
}: {
  item: ProductKnowledgeBase;
  facilityId: string;
  locationId: string;
  added: boolean;
  starred: boolean;
  onStar: () => void;
  onSelect: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const {
    data: lots,
    isLoading,
    isError,
    refetch,
  } = useQuery(dispenseInventoryQuery(facilityId, locationId, item.id));
  const stock = lots ? summarizeStock(lots) : undefined;
  const inStock = !!stock && isPositive(stock.available);

  return (
    <div className="relative flex min-w-0 items-center">
      <CommandItem
        value={item.id}
        data-id={item.id}
        disabled={!inStock}
        onSelect={onSelect}
        aria-labelledby={`${id}-name`}
        aria-describedby={`${id}-stock${added ? ` ${id}-added` : ""}`}
        className={cn(
          popoverListItem,
          popoverListItemWithAction,
          isError && "pe-20",
          "min-w-0 flex-1 cursor-pointer [&>svg:last-child]:hidden",
        )}
      >
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          {/* Long unbroken names wrap rather than run under the star. */}
          <span id={`${id}-name`} className="font-medium wrap-anywhere">
            {item.name}
          </span>
          <span
            id={`${id}-stock`}
            className={cn(
              "text-xs",
              !isLoading && !inStock
                ? "text-destructive"
                : "text-muted-foreground",
            )}
          >
            {isLoading
              ? t("loading_stock")
              : isError
                ? t("dispense_stock_load_failed")
                : inStock
                  ? [
                      t("dispense_available_quantity", {
                        quantity: formatQuantity(stock.available),
                      }),
                      stock.expiry &&
                        t("dispense_expiry_short", {
                          date: formatDate(stock.expiry, "MM/yy"),
                        }),
                    ]
                      .filter(Boolean)
                      .join(" · ")
                  : t("out_of_stock_here")}
          </span>
        </span>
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
      {/* A failed lookup isn't "out of stock": it can be tried again. */}
      {isError && (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={`${t("retry")}: ${item.name}`}
          onPointerDown={(event) => event.preventDefault()}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            refetch();
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.stopPropagation();
            }
          }}
          // Beside the star, which sits at the row's end.
          className="absolute end-10 text-muted-foreground hover:text-foreground"
        >
          <RotateCw aria-hidden="true" />
        </Button>
      )}
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={t(starred ? "remove_from_favorites" : "add_to_favorites")}
        aria-pressed={starred}
        onPointerDown={(event) => event.preventDefault()}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          onStar();
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.stopPropagation();
          }
        }}
        className={cn(
          popoverListAction,
          "text-muted-foreground hover:text-foreground",
        )}
      >
        <Star className={cn(starred && "fill-current text-warning-500")} />
      </Button>
    </div>
  );
}
