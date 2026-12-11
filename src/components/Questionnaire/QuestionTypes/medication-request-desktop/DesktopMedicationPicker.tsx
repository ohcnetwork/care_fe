import { useQuery } from "@tanstack/react-query";
import {
  ChevronLeft,
  ChevronRight,
  Folder,
  List,
  ListFilter,
  Plus,
  RotateCcw,
  Search,
  Star,
  X,
} from "lucide-react";
import {
  KeyboardEvent,
  useEffect,
  useEffectEvent,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { Trans, useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Combobox,
  ComboboxCollection,
  ComboboxContent,
  ComboboxGroup,
  ComboboxInput,
  ComboboxItem,
  ComboboxLabel,
  ComboboxList,
  ComboboxSeparator,
} from "@/components/ui/combobox";
import { InputGroupAddon, InputGroupButton } from "@/components/ui/input-group";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { Spinner } from "@/components/ui/spinner";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

import { MedicationSourcePills } from "@/components/Questionnaire/QuestionTypes/MedicationSourcePills";
import { isBusyElsewhere } from "@/components/Questionnaire/QuestionTypes/isBusyElsewhere";
import {
  CategoryStep,
  DEFAULT_MEDICATION_SOURCE,
  MedicationResultGroup,
  MedicationResultRow,
  MedicationSource,
  productCategoriesOptions,
  productCategorySearchOptions,
  useMedicationSearch,
  useWhenVisible,
} from "@/components/Questionnaire/QuestionTypes/useMedicationSearch";
import {
  isStarShortcut,
  STAR_SHORTCUT_ARIA,
  STAR_SHORTCUT_KEYS,
} from "@/components/Questionnaire/starShortcut";

import { Code } from "@/types/base/code/code";
import { ProductKnowledgeBase } from "@/types/inventory/productKnowledge/productKnowledge";

const CATEGORY = "category:";
/** While browsing a category's sub-categories: list the category itself. */
const SHOW_ALL = "show-all";
/** After the products a search found: the same search in the catalog. */
const SEARCH_CATALOG = "search-catalog";
/** The end of the list: its next page loads once this shows. */
const LOAD_PAGE = "load-page";
/** A tier of a search still on its way: its row says so, in its place. */
const SEARCHING_PRODUCTS = "searching:products";
const SEARCHING_CATALOG = "searching:catalog";
/** The categories failed to load: a row that tries again. */
const RETRY_CATEGORIES = "retry-categories";

interface PickerGroup {
  value: string;
  heading?: string;
  items: string[];
}

/** The popup's header while filtering: a back button and where it leads. */
function BackHeader({
  label,
  title,
  onBack,
}: {
  label: string;
  title: string;
  onBack: () => void;
}) {
  return (
    <div className="flex items-center gap-1.5 border-b p-1 text-sm font-medium">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={label}
        onPointerDown={(event) => event.preventDefault()}
        onClick={(event) => {
          event.stopPropagation();
          onBack();
        }}
      >
        <ChevronLeft aria-hidden="true" />
      </Button>
      <span className="truncate">{title}</span>
    </div>
  );
}

interface DesktopMedicationPickerProps {
  /** The search field's id, so the table can hand focus back to it. */
  id?: string;
  placeholder: string;
  disabled?: boolean;
  facilityId?: string;
  isProductListed: (product: ProductKnowledgeBase) => boolean;
  isCodeListed: (code: Code) => boolean;
  onPickProduct: (product: ProductKnowledgeBase) => void;
  onPickCode: (code: Code) => void;
  /**
   * Open the list once it renders, as the diagnosis question does, unless
   * someone is busy in another field or dialog.
   */
  autoOpen?: boolean;
}

/**
 * The search that adds a medicine. Pills pick the source: the inventory's
 * products, the starred medicines, or the catalog's generic ones; Tab from
 * the field reaches them. "/" (or the filter button) browses the product
 * categories; each picked
 * category is a chip that narrows the list, Backspace takes the last one
 * off. Ctrl+D (⌘D) stars the highlighted medicine.
 */
export function DesktopMedicationPicker({
  id,
  placeholder,
  disabled,
  facilityId,
  isProductListed,
  isCodeListed,
  onPickProduct,
  onPickCode,
  autoOpen,
}: DesktopMedicationPickerProps) {
  const { t } = useTranslation();
  const fieldRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const [open, setOpen] = useState(false);
  // Picking a category narrows the list: the popup stays open.
  const keepOpen = useRef(false);
  const [search, setSearch] = useState("");
  const [source, setSource] = useState<MedicationSource>(
    DEFAULT_MEDICATION_SOURCE,
  );
  const pillsRef = useRef<HTMLDivElement>(null);
  /** Whether the popup lists categories (after "/") instead of medicines. */
  const [browsing, setBrowsing] = useState(false);
  const [path, setPath] = useState<CategoryStep[]>([]);
  const [announcement, setAnnouncement] = useState("");

  const focusInput = () =>
    requestAnimationFrame(() =>
      fieldRef.current?.querySelector<HTMLInputElement>("input")?.focus(),
    );
  const stayOpen = () => {
    keepOpen.current = true;
    requestAnimationFrame(() => (keepOpen.current = false));
  };

  // Decided once, on the first render.
  const autoOpenDecided = useRef(false);
  const openOnLoad = useEffectEvent(() => {
    if (autoOpenDecided.current) return;
    autoOpenDecided.current = true;
    if (!autoOpen || disabled || isBusyElsewhere()) return;
    const field = fieldRef.current;
    if (!field) return;
    // A form added at the end of the page may be out of view.
    const { top, bottom } = field.getBoundingClientRect();
    if (top < 0 || bottom > window.innerHeight) {
      field.scrollIntoView({ block: "center" });
    }
    field.querySelector<HTMLInputElement>("input")?.focus();
    setOpen(true);
  });
  useEffect(() => {
    // After this frame, so a picker that just added the form has let go.
    const frame = requestAnimationFrame(() => openOnLoad());
    return () => cancelAnimationFrame(frame);
  }, []);

  // Children of the deepest picked category (or the top level): to browse
  // after "/", and as folders after the starred and recent medicines.
  const parent = path.at(-1);
  const foldersOn =
    !browsing && source === "products" && (!parent || parent.hasChildren);
  const categoriesQuery = useQuery(
    productCategoriesOptions(
      facilityId,
      parent?.slug,
      open && (browsing || foldersOn),
    ),
  );
  const levelCategories = categoriesQuery.data?.results ?? [];
  const filterSearch = search.replace(/^\/+/, "").trim().toLowerCase();
  // After "/", the text filters them by name.
  const categories = browsing
    ? levelCategories.filter(
        (category) =>
          !filterSearch || category.title.toLowerCase().includes(filterSearch),
      )
    : levelCategories;
  const folders = foldersOn && !search.trim() ? levelCategories : [];
  // Where the categories would be, a failed request leaves a row to retry:
  // without them, the products are not listed either.
  const retryCategories =
    categoriesQuery.isError &&
    !categoriesQuery.isFetching &&
    (browsing || (foldersOn && !search.trim()));
  // Without categories (or a facility to have them), every product is listed.
  const listAll =
    !facilityId ||
    (!parent && categoriesQuery.isSuccess && !levelCategories.length);

  // Typing in Products also offers the categories it names, as filters.
  const categorySearch = search.trim();
  const foundCategoriesQuery = useQuery(
    productCategorySearchOptions(
      facilityId,
      categorySearch,
      open && source === "products" && !browsing && !path.length,
    ),
  );
  const foundCategories =
    categorySearch && source === "products" && !browsing && !path.length
      ? (foundCategoriesQuery.data?.results ?? [])
      : [];

  const {
    groups,
    loading,
    failed,
    canSearchCatalog,
    productsNotFound,
    productsSearching,
    catalogSearching,
    morePages,
  } = useMedicationSearch({
    enabled: open && !browsing,
    source,
    search,
    categories: path,
    listAll,
    facilityId,
    isProductListed,
    isCodeListed,
    onPickProduct,
    onPickCode,
  });

  const loadPageRef = useWhenVisible(
    morePages.loadMore,
    morePages.hasMore && !morePages.loadingMore && !morePages.failed,
  );

  const rowsByKey = useMemo(() => {
    const map = new Map<string, MedicationResultRow>();
    groups.forEach((group) =>
      group.rows.forEach((row) => map.set(row.key, row)),
    );
    return map;
  }, [groups]);
  // Medicines listed that a star keeps at the top: the footer says how.
  const canStar =
    !browsing && [...rowsByKey.values()].some((row) => row.onToggleStar);

  /** A group's rows; the list's end loads its next page. */
  const medicineGroup = (group: MedicationResultGroup): PickerGroup => ({
    value: group.key,
    heading: group.heading,
    items: [
      ...group.rows.map((row) => row.key),
      ...(group.key === "all" && morePages.hasMore ? [LOAD_PAGE] : []),
    ],
  });
  const categoryGroup = (
    value: string,
    list: typeof categories,
    heading = t("categories"),
  ): PickerGroup[] =>
    list.length
      ? [
          {
            value,
            heading,
            items: list.map((category) => `${CATEGORY}${category.slug}`),
          },
        ]
      : [];
  // A search's categories: those it names, then every top one, to narrow
  // the search to (the server's search is fuzzy, so what it found may not be
  // what was meant).
  const categoryMatches =
    !!search.trim() && foldersOn && !parent
      ? [
          ...foundCategories,
          ...levelCategories.filter(
            (category) =>
              !foundCategories.some((entry) => entry.slug === category.slug),
          ),
        ]
      : foundCategories;
  const isPinned = (group: MedicationResultGroup) =>
    group.key === "starred" || group.key === "recent";

  const items: PickerGroup[] = browsing
    ? [
        {
          value: "categories",
          items: retryCategories
            ? [RETRY_CATEGORIES]
            : [
                ...(parent && !filterSearch ? [SHOW_ALL] : []),
                ...categories.map((category) => `${CATEGORY}${category.slug}`),
              ],
        },
      ]
    : [
        // Starred and recent, then the folders (in a category, then its
        // medicines).
        ...groups.filter(isPinned).map(medicineGroup),
        // What starred and recent matched shows at once; the products
        // follow.
        ...(productsSearching
          ? [{ value: "products-searching", items: [SEARCHING_PRODUCTS] }]
          : []),
        ...(retryCategories
          ? [{ value: "folders", items: [RETRY_CATEGORIES] }]
          : categoryGroup("folders", folders)),
        ...groups
          .filter((group) => !isPinned(group) && group.key !== "catalog")
          .map(medicineGroup),
        // A page whose medicines all show above, as starred or recent, leaves
        // no list to end with the next page: it still loads.
        ...(morePages.hasMore && !groups.some((group) => group.key === "all")
          ? [{ value: "all", items: [LOAD_PAGE] }]
          : []),
        // Then the categories, and the catalog's matches.
        ...categoryGroup(
          "found-categories",
          categoryMatches,
          productsNotFound ? t("no_products_look_in_category") : undefined,
        ),
        ...(catalogSearching
          ? [{ value: "catalog-searching", items: [SEARCHING_CATALOG] }]
          : []),
        ...groups
          .filter((group) => group.key === "catalog")
          .map((group) => ({
            ...medicineGroup(group),
            // The categories above already say no product matched.
            heading:
              productsNotFound && categoryMatches.length
                ? t("from_catalog")
                : group.heading,
          })),
        ...(canSearchCatalog
          ? [{ value: "more", items: [SEARCH_CATALOG] }]
          : []),
      ];

  /** A source other than the products drops the category filter. */
  const changeSource = (next: MedicationSource) => {
    setSource(next);
    if (next !== "products") {
      setPath([]);
      if (browsing) closeFilters();
    }
    setAnnouncement(t(`medication_source_${next}`));
  };

  // ─── Filters ────────────────────────────────────────────────────────────
  /** "/": the categories under the picked one (or the top ones). */
  const openFilters = () => {
    setSource("products");
    setBrowsing(true);
    setSearch("/");
    setOpen(true);
    focusInput();
  };

  const closeFilters = () => {
    setBrowsing(false);
    setSearch("");
  };

  /** Drops a category chip and its children, and shows that level again. */
  const removeCategory = (depth: number) => {
    stayOpen();
    setPath(path.slice(0, depth));
    // Browsing, that level's categories; else its folders and medicines.
    setSearch(browsing ? "/" : "");
    setOpen(true);
    focusInput();
  };

  /** Back up one category, or out of the categories from the top ones. */
  const backFromCategories = () => {
    if (path.length) removeCategory(path.length - 1);
    else closeFilters();
  };

  const clearAll = () => {
    setSearch("");
    setBrowsing(false);
    setPath([]);
    focusInput();
  };

  const pick = (value: string | null) => {
    if (!value) return;
    if (value === SHOW_ALL) {
      stayOpen();
      closeFilters();
      return;
    }
    if (value === SEARCH_CATALOG) {
      stayOpen();
      changeSource("catalog");
      return;
    }
    if (value === LOAD_PAGE) {
      stayOpen();
      morePages.loadMore();
      return;
    }
    if (value === RETRY_CATEGORIES) {
      stayOpen();
      categoriesQuery.refetch();
      return;
    }
    if (value.startsWith(CATEGORY)) {
      const slug = value.slice(CATEGORY.length);
      const category =
        categories.find((entry) => entry.slug === slug) ??
        foundCategories.find((entry) => entry.slug === slug);
      if (!category) return;
      stayOpen();
      setPath([
        ...path,
        {
          slug: category.slug,
          title: category.title,
          hasChildren: category.has_children,
        },
      ]);
      // Keep browsing into a category that has its own categories. One
      // found by a search is a filter at once: its products, and those of
      // its sub-categories. One offered as a place to look keeps the
      // search, now in it; one the search named was the search.
      const named = foundCategories.some((entry) => entry.slug === slug);
      if (browsing && category.has_children) setSearch("/");
      else if (browsing || named || !search.trim()) closeFilters();
      return;
    }
    const row = rowsByKey.get(value);
    if (!row) return;
    row.onPick();
    setSearch("");
  };

  const toggleStar = (row: MedicationResultRow) => {
    // Said once the server has it: a failed request changes nothing.
    row.onToggleStar?.(() =>
      setAnnouncement(
        t(row.starred ? "medication_unstarred" : "medication_starred", {
          name: row.title,
        }),
      ),
    );
  };

  const hasFilters = !!search || path.length > 0;
  const activeRow = (input: HTMLInputElement) => {
    const optionId = input.getAttribute("aria-activedescendant");
    const key = optionId
      ? document.getElementById(optionId)?.dataset.rowKey
      : undefined;
    return key ? rowsByKey.get(key) : undefined;
  };

  const focusPills = () =>
    pillsRef.current
      ?.querySelector<HTMLButtonElement>("[aria-pressed=true]")
      ?.focus();

  /** From the pills back to the field, where the list's keys work. */
  const onPillsKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // Tab leaves the picker, as a Tab from the field would: focus goes back
    // to the field first, and the browser's Tab moves on from there.
    if (event.key === "Tab" && !event.shiftKey) {
      event.stopPropagation();
      fieldRef.current?.querySelector<HTMLInputElement>("input")?.focus();
      setOpen(false);
      return;
    }
    if (["ArrowDown", "Tab", "Escape"].includes(event.key)) {
      event.preventDefault();
      event.stopPropagation();
      focusInput();
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const value = event.currentTarget.value;
    // Tab reaches the source pills while the list is open.
    if (
      event.key === "Tab" &&
      !event.shiftKey &&
      open &&
      !browsing &&
      pillsRef.current
    ) {
      event.preventDefault();
      focusPills();
      return;
    }
    // Ctrl+D (⌘D) stars the highlighted medicine.
    if (isStarShortcut(event)) {
      const row = activeRow(event.currentTarget);
      if (row?.onToggleStar) {
        event.preventDefault();
        toggleStar(row);
      }
      return;
    }
    // Choosing a category, Enter takes the top one when none is
    // highlighted (the list changed under the field, not by typing).
    if (
      event.key === "Enter" &&
      browsing &&
      !event.currentTarget.getAttribute("aria-activedescendant")
    ) {
      const first = items[0]?.items[0];
      event.preventDefault();
      event.stopPropagation();
      if (first) pick(first);
      return;
    }
    if (event.key === "Escape" && browsing) {
      event.preventDefault();
      event.stopPropagation();
      backFromCategories();
      return;
    }
    // Backspace on an empty field (or the "/") takes the last chip off.
    if (
      (event.key === "Backspace" || event.key === "Delete") &&
      (value === "" || value === "/")
    ) {
      if (path.length) {
        event.preventDefault();
        removeCategory(path.length - 1);
      } else if (browsing) {
        event.preventDefault();
        closeFilters();
      }
    }
  };

  // ─── Rendering ──────────────────────────────────────────────────────────
  const renderRow = (key: string) => {
    const row = rowsByKey.get(key);
    if (!row) return null;
    return (
      <div key={key} className="relative flex items-center">
        <ComboboxItem
          value={key}
          data-row-key={key}
          // The default list row, as in the diagnosis list: 48px to tap on a
          // phone, 40px from md. The end keeps room for the star (pr, to
          // override the item's own pr-8).
          className="min-h-12 flex-1 gap-3 py-1.5 ps-3 pr-12 md:min-h-10"
        >
          <span className="flex min-w-0 flex-1 flex-col items-start gap-0.5">
            {/* A long name wraps; one without spaces breaks anywhere. */}
            <span className="w-full text-sm font-medium wrap-anywhere">
              {row.title}
            </span>
            {row.detail && (
              <span className="text-muted-foreground w-full truncate text-xs">
                {row.detail}
              </span>
            )}
          </span>
          {/* As CareUI: the source badge at the end, before the star. A
              product needs none. */}
          {(row.source === "catalog" || row.listed) && (
            <span className="flex shrink-0 items-center gap-1.5">
              {row.source === "catalog" && (
                <Badge variant="info" size="sm">
                  {t("catalog")}
                </Badge>
              )}
              {row.listed && (
                <Badge variant="neutral" size="sm">
                  {t("in_list")}
                </Badge>
              )}
            </span>
          )}
        </ComboboxItem>
        {row.onToggleStar && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="absolute end-1"
            aria-label={`${row.starred ? t("unstar") : t("star")}: ${row.title}`}
            aria-pressed={row.starred}
            onPointerDown={(event) => event.preventDefault()}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              toggleStar(row);
            }}
          >
            <Star
              aria-hidden="true"
              className={cn(
                "size-4",
                row.starred && "fill-current text-warning-500",
              )}
            />
          </Button>
        )}
      </div>
    );
  };

  const renderSearching = (value: string) => (
    <ComboboxItem
      key={value}
      value={value}
      disabled
      className="text-muted-foreground min-h-10 gap-2 ps-3"
    >
      <Spinner aria-hidden="true" />
      {value === SEARCHING_PRODUCTS
        ? t("searching_products")
        : t("searching_catalog")}
    </ComboboxItem>
  );

  const renderLoadPage = (value: string) =>
    morePages.failed && !morePages.loadingMore ? (
      // Retried when picked, as a row: Enter or a click.
      <ComboboxItem
        key={value}
        value={value}
        className="text-destructive min-h-10 gap-2 ps-3"
      >
        <RotateCcw aria-hidden="true" />
        {t("load_more_failed")}
      </ComboboxItem>
    ) : (
      <ComboboxItem
        key={value}
        value={value}
        disabled
        className="text-muted-foreground min-h-10 gap-2 ps-3"
      >
        <span ref={loadPageRef} className="flex items-center gap-2">
          <Spinner aria-hidden="true" />
          {t("loading_more")}
        </span>
      </ComboboxItem>
    );

  const renderCategory = (value: string) => {
    if (value === SEARCH_CATALOG) {
      return (
        <ComboboxItem
          key={value}
          value={value}
          className="text-primary min-h-12 gap-3 md:min-h-10"
        >
          <Search aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate">
            {t("search_catalog_for", { search: search.trim() })}
          </span>
        </ComboboxItem>
      );
    }
    if (value === RETRY_CATEGORIES) {
      // Retried when picked, as a row: Enter or a click.
      return (
        <ComboboxItem
          key={value}
          value={value}
          className="text-destructive min-h-12 gap-3 md:min-h-10"
        >
          <RotateCcw aria-hidden="true" />
          {t("load_categories_failed")}
        </ComboboxItem>
      );
    }
    if (value === SHOW_ALL) {
      return (
        <ComboboxItem
          key={value}
          value={value}
          className="min-h-12 gap-3 md:min-h-10"
        >
          <List aria-hidden="true" className="text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate">
            {t("show_all_in_category", { category: parent?.title })}
          </span>
        </ComboboxItem>
      );
    }
    const category = [...categories, ...foundCategories].find(
      (entry) => `${CATEGORY}${entry.slug}` === value,
    );
    if (!category) return null;
    return (
      <ComboboxItem
        key={value}
        value={value}
        // The chevron as far from the end as the folder from the start: no
        // room for the item's check mark, which a category never shows.
        className="min-h-12 gap-3 pr-2 md:min-h-10"
      >
        <Folder aria-hidden="true" className="text-muted-foreground" />
        <span className="flex min-w-0 flex-1 flex-col items-start gap-0.5">
          <span className="w-full wrap-anywhere">{category.title}</span>
          {/* Found by a search: where it sits. */}
          {!browsing && !!search.trim() && category.parent && (
            <span className="text-muted-foreground w-full truncate text-xs">
              {category.parent.title}
            </span>
          )}
        </span>
        {/* A folder opens; while browsing, one with sub-categories. */}
        {(!browsing || category.has_children) && (
          <ChevronRight aria-hidden="true" className="text-muted-foreground" />
        )}
      </ComboboxItem>
    );
  };

  const status = browsing
    ? categoriesQuery.isLoading ||
      (categoriesQuery.isError && categoriesQuery.isFetching)
      ? "loading"
      : retryCategories
        ? null
        : !categories.length
          ? "no_categories"
          : null
    : items.length
      ? null
      : loading || (foldersOn && categoriesQuery.isFetching)
        ? "searching"
        : failed
          ? "error"
          : search.trim() || source === "products"
            ? "none"
            : source === "starred"
              ? "no_starred"
              : "type_catalog";

  const statusText = {
    no_categories: t("no_categories_match"),
    loading: t("loading"),
    searching: t("searching"),
    error: t("something_went_wrong"),
    none: t("no_medicines_match"),
    no_starred: t("no_starred_medicines"),
    type_catalog: t("type_to_search_catalog"),
  } as const;

  const pathTitle = path.map((step) => step.title).join(" › ");

  return (
    <Combobox
      items={items}
      open={open}
      onOpenChange={(next) => {
        if (!next && keepOpen.current) {
          keepOpen.current = false;
          return;
        }
        setOpen(next);
        // Closing while filtering drops the "/" that opened the filters.
        if (!next && browsing) closeFilters();
      }}
      value={null}
      inputValue={search}
      onInputValueChange={(value, details) => {
        if (details.reason !== "input-change") return;
        setSearch(value);
        // "/" on its own browses the categories; inside a name, as in
        // "amoxicillin/clavulanate", it's just a "/".
        if (value === "/" && !browsing) {
          setSource("products");
          setBrowsing(true);
        }
        if (browsing && !value.startsWith("/")) setBrowsing(false);
      }}
      onValueChange={pick}
      filter={null}
      autoHighlight
      openOnInputClick
      disabled={disabled}
    >
      <div ref={fieldRef} className="w-full">
        <ComboboxInput
          id={id}
          aria-label={t("search_medication")}
          aria-keyshortcuts={STAR_SHORTCUT_ARIA}
          placeholder={
            !open
              ? placeholder
              : path.length
                ? t("search_in_category", { category: path.at(-1)?.title })
                : source === "catalog"
                  ? t("search_catalog")
                  : source === "starred"
                    ? t("search_starred_medicines")
                    : t("search_medication_or_filter")
          }
          showTrigger={false}
          className={cn(
            "border-primary w-full",
            path.length > 0 && "max-sm:h-auto max-sm:flex-wrap",
          )}
          onKeyDown={onKeyDown}
        >
          <InputGroupAddon
            align="inline-start"
            className="text-primary gap-1.5"
          >
            {path.length ? (
              <Search aria-hidden="true" />
            ) : (
              <Plus aria-hidden="true" />
            )}
            {path.map((category, depth) => (
              <Badge
                key={category.slug}
                variant="success"
                className="max-w-40"
                onKeyDown={(event) => {
                  // Backspace or Delete on the focused close button.
                  if (
                    (event.key === "Backspace" || event.key === "Delete") &&
                    event.target instanceof HTMLButtonElement
                  ) {
                    event.preventDefault();
                    event.stopPropagation();
                    removeCategory(depth);
                  }
                }}
                onClose={(event) => {
                  event.stopPropagation();
                  removeCategory(depth);
                }}
              >
                <span className="truncate">{category.title}</span>
              </Badge>
            ))}
          </InputGroupAddon>
          <InputGroupAddon align="inline-end">
            {hasFilters && (
              <InputGroupButton
                variant="ghost"
                size="xs"
                aria-label={t("clear_all_filters")}
                onPointerDown={(event) => event.preventDefault()}
                onClick={(event) => {
                  event.stopPropagation();
                  clearAll();
                }}
              >
                <X aria-hidden="true" />
                {t("clear")}
              </InputGroupButton>
            )}
            <Tooltip>
              <TooltipTrigger asChild>
                <InputGroupButton
                  variant="ghost"
                  size="icon-xs"
                  aria-label={t("filter_by_category")}
                  aria-expanded={!!browsing}
                  aria-controls={listId}
                  onPointerDown={(event) => event.preventDefault()}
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
          </InputGroupAddon>
        </ComboboxInput>
      </div>
      <ComboboxContent
        anchor={fieldRef}
        align="start"
        // Like the diagnosis list: below the field (above when there is no
        // room), as wide as the field between 24rem and 2xl, and a column,
        // so the list shrinks to the room on screen.
        className="flex max-w-2xl min-w-96 flex-col data-[chips=true]:min-w-96"
      >
        {browsing && (
          <BackHeader
            label={path.length ? t("back") : t("back_to_medicines")}
            title={parent ? parent.title : t("filter_by_category")}
            onBack={backFromCategories}
          />
        )}
        {!browsing && path.length > 0 && (
          <BackHeader
            label={t("back")}
            title={pathTitle}
            onBack={() => removeCategory(path.length - 1)}
          />
        )}
        {!browsing && !path.length && (
          <div className="border-b p-2">
            <MedicationSourcePills
              ref={pillsRef}
              value={source}
              keepFocus
              onChange={changeSource}
              onKeyDown={onPillsKeyDown}
            />
          </div>
        )}
        <ComboboxList
          id={listId}
          showScrollbar
          // Up to 24rem tall, as the diagnosis list.
          className="max-h-96 min-h-0"
        >
          {(group: PickerGroup, index: number) => (
            // As CareUI: an inset rule between groups, not a full-width border.
            <ComboboxGroup
              key={group.value}
              items={group.items}
              className="border-t-0"
            >
              {group.heading && (
                <ComboboxLabel className="px-2 py-2 text-xs font-medium text-muted-foreground">
                  {group.heading}
                </ComboboxLabel>
              )}
              <ComboboxCollection>
                {(value: string) =>
                  rowsByKey.has(value)
                    ? renderRow(value)
                    : value === LOAD_PAGE
                      ? renderLoadPage(value)
                      : value === SEARCHING_PRODUCTS ||
                          value === SEARCHING_CATALOG
                        ? renderSearching(value)
                        : renderCategory(value)
                }
              </ComboboxCollection>
              {index < items.length - 1 && (
                <ComboboxSeparator className="mx-0" />
              )}
            </ComboboxGroup>
          )}
        </ComboboxList>
        {status && (
          <p
            role={status === "error" ? "alert" : "status"}
            className={cn(
              "flex items-center justify-center gap-2 px-3 py-6 text-center text-sm",
              status === "error" ? "text-destructive" : "text-muted-foreground",
            )}
          >
            {(status === "loading" || status === "searching") && (
              <Spinner aria-hidden="true" />
            )}
            {statusText[status]}
          </p>
        )}
        {/* As the other pickers: the keys, for those who use them. The star
            buttons are for the pointer; the field keeps focus for the list. */}
        {canStar && (
          <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 border-t px-3 py-2 text-xs text-muted-foreground">
            <Trans
              i18nKey="valueset_enter_hint"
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
        <div className="sr-only" role="status" aria-live="polite">
          {announcement}
        </div>
      </ComboboxContent>
    </Combobox>
  );
}
