import { useQuery } from "@tanstack/react-query";
import {
  ChevronRight,
  Folder,
  ListFilter,
  RotateCcw,
  Search,
  Star,
} from "lucide-react";
import { ReactNode, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerBody,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { FieldTitle } from "@/components/ui/field";
import { Indicator } from "@/components/ui/indicator";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from "@/components/ui/item";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";

import { Code } from "@/types/base/code/code";
import { ResourceCategoryRead } from "@/types/base/resourceCategory/resourceCategory";
import { ProductKnowledgeBase } from "@/types/inventory/productKnowledge/productKnowledge";

import { MedicationSourcePills } from "@/components/Questionnaire/QuestionTypes/MedicationSourcePills";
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
import { MobileMedicationFilters } from "./MobileMedicationFilters";

type ResultRow = MedicationResultRow;

function ResultGroup({
  heading,
  rows,
  separated,
  onToggleStar,
}: {
  heading: string;
  rows: ResultRow[];
  /** A rule above it, between it and the group before. */
  separated?: boolean;
  onToggleStar: (row: ResultRow) => void;
}) {
  const { t } = useTranslation();
  const headingId = useId();
  if (!rows.length) return null;
  return (
    <div
      role="group"
      aria-labelledby={heading ? headingId : undefined}
      className="flex flex-col"
    >
      {separated && <Separator className="mx-2 my-1 data-horizontal:w-auto" />}
      {heading && (
        <FieldTitle
          id={headingId}
          className="px-3 pt-2 pb-1 text-muted-foreground"
        >
          {heading}
        </FieldTitle>
      )}
      {rows.map((row) => (
        <div key={row.key} className="relative">
          <Item
            asChild
            size="sm"
            className={cn(
              "min-h-14 flex-nowrap text-left active:bg-muted",
              row.onToggleStar && "pe-14",
            )}
          >
            <button type="button" onClick={row.onPick}>
              <ItemContent className="min-w-0 gap-0.5">
                {/* A name without spaces breaks anywhere rather than
                    widening the row past the drawer. */}
                <ItemTitle className="line-clamp-none wrap-anywhere">
                  {row.title}
                </ItemTitle>
                {row.detail && (
                  <ItemDescription className="truncate">
                    {row.detail}
                  </ItemDescription>
                )}
              </ItemContent>
              {/* As CareUI: the source badge at the end, before the star.
                  A product needs none. */}
              {row.source === "catalog" && (
                <Badge variant="info" className="shrink-0">
                  {t("catalog")}
                </Badge>
              )}
              {row.listed && (
                <Badge variant="neutral" className="shrink-0">
                  {t("in_list")}
                </Badge>
              )}
            </button>
          </Item>
          {row.onToggleStar && (
            <Button
              type="button"
              variant="ghost"
              size="icon-lg"
              aria-label={`${row.starred ? t("unstar") : t("star")}: ${row.title}`}
              aria-pressed={row.starred}
              className="absolute end-1 top-1/2 -translate-y-1/2"
              onClick={() => onToggleStar(row)}
            >
              <Star
                aria-hidden="true"
                className={cn(
                  "size-5",
                  row.starred && "fill-current text-warning-500",
                )}
              />
            </Button>
          )}
        </div>
      ))}
    </div>
  );
}

/** Categories as folders: each one, opened, lists its products (and those
 *  of its sub-categories). */
function CategoryGroup({
  categories,
  separated,
  showParent,
  heading,
  onPick,
}: {
  categories: ResourceCategoryRead[];
  /** Instead of "Categories". */
  heading?: string;
  separated: boolean;
  /** Found by a search: where each one sits. */
  showParent?: boolean;
  onPick: (category: ResourceCategoryRead) => void;
}) {
  const { t } = useTranslation();
  const headingId = useId();
  return (
    <div role="group" aria-labelledby={headingId} className="flex flex-col">
      {separated && <Separator className="mx-2 my-1 data-horizontal:w-auto" />}
      <FieldTitle
        id={headingId}
        className="px-3 pt-2 pb-1 text-muted-foreground"
      >
        {heading ?? t("categories")}
      </FieldTitle>
      {categories.map((category) => (
        <Item
          key={category.slug}
          asChild
          size="sm"
          className="min-h-14 flex-nowrap text-left active:bg-muted"
        >
          <button type="button" onClick={() => onPick(category)}>
            <Folder
              aria-hidden="true"
              className="text-muted-foreground size-5"
            />
            <ItemContent className="min-w-0 gap-0.5">
              <ItemTitle className="line-clamp-none wrap-anywhere">
                {category.title}
              </ItemTitle>
              {showParent && category.parent && (
                <ItemDescription className="truncate">
                  {category.parent.title}
                </ItemDescription>
              )}
            </ItemContent>
            <ChevronRight
              aria-hidden="true"
              className="text-muted-foreground size-5"
            />
          </button>
        </Item>
      ))}
    </div>
  );
}

/** A tier of a search still on its way, in its place in the list. */
function SearchingLine({ children }: { children: ReactNode }) {
  return (
    <p
      role="status"
      className="text-muted-foreground flex items-center gap-2 px-3 py-3 text-sm"
    >
      <Spinner aria-hidden="true" />
      {children}
    </p>
  );
}

function StatusLine({
  children,
  tone = "muted",
}: {
  children: ReactNode;
  tone?: "muted" | "error";
}) {
  return (
    <p
      role={tone === "error" ? "alert" : "status"}
      className={
        tone === "error"
          ? "text-destructive px-3 py-8 text-center text-sm"
          : "text-muted-foreground flex items-center justify-center gap-2 px-3 py-8 text-center text-sm"
      }
    >
      {children}
    </p>
  );
}

interface MobileMedicationSearchProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  hasMedications: boolean;
  facilityId?: string;
  isProductListed: (product: ProductKnowledgeBase) => boolean;
  isCodeListed: (code: Code) => boolean;
  onPickProduct: (product: ProductKnowledgeBase) => void;
  onPickCode: (code: Code) => void;
  /** Rendered inside the drawer, so a drawer it holds nests on top. */
  children?: ReactNode;
}

/**
 * Search for a medicine to add: a title with the close button beside it, one
 * full-width field with its filter button inside, and whole-row results. Uses the same requests as
 * the desktop MedicationValueSetSelect.
 */
export function MobileMedicationSearch({
  open,
  onOpenChange,
  hasMedications,
  facilityId,
  isProductListed,
  isCodeListed,
  onPickProduct,
  onPickCode,
  children,
}: MobileMedicationSearchProps) {
  const { t } = useTranslation();
  const [search, setSearch] = useState("");
  const [categories, setCategories] = useState<CategoryStep[]>([]);
  const [source, setSource] = useState<MedicationSource>(
    DEFAULT_MEDICATION_SOURCE,
  );
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const filterSummary = categories.map((step) => step.title).join(" › ");
  const searchRef = useRef<HTMLInputElement>(null);

  // Typing in Products also offers the categories it names, as filters.
  const trimmed = search.trim();
  const findCategories = open && source === "products" && !categories.length;
  const foundCategoriesQuery = useQuery(
    productCategorySearchOptions(facilityId, trimmed, findCategories),
  );
  const foundCategories =
    findCategories && trimmed ? (foundCategoriesQuery.data?.results ?? []) : [];

  // The folders after the starred and recent medicines: the picked
  // category's sub-categories, or the top ones.
  const parent = categories.at(-1);
  const foldersOn =
    open && source === "products" && (!parent || parent.hasChildren);
  const foldersQuery = useQuery(
    productCategoriesOptions(facilityId, parent?.slug, foldersOn),
  );
  const levelCategories = foldersOn ? (foldersQuery.data?.results ?? []) : [];
  const folders = trimmed ? [] : levelCategories;
  // Without categories (or a facility to have them), every product is listed.
  const listAll =
    !facilityId ||
    (!parent && foldersQuery.isSuccess && !foldersQuery.data?.results.length);

  const bodyRef = useRef<HTMLDivElement>(null);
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
    enabled: open,
    source,
    search,
    categories,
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

  /** A source other than the products drops the category filter. */
  const changeSource = (next: MedicationSource) => {
    setSource(next);
    if (next !== "products") setCategories([]);
    setAnnouncement(t(`medication_source_${next}`));
  };

  const pickCategories = (next: CategoryStep[]) => {
    setCategories(next);
    if (next.length) setSource("products");
    // A new list starts at its top.
    bodyRef.current?.scrollTo({ top: 0 });
  };

  const toStep = (category: ResourceCategoryRead): CategoryStep => ({
    slug: category.slug,
    title: category.title,
    hasChildren: category.has_children,
  });

  const isPinned = (group: MedicationResultGroup) =>
    group.key === "starred" || group.key === "recent";
  const pinned = groups.filter(isPinned);
  const listed = groups.filter(
    (group) => !isPinned(group) && group.key !== "catalog",
  );
  const fromCatalog = groups.filter((group) => group.key === "catalog");
  const resultGroup = (group: MedicationResultGroup, separated: boolean) => (
    <ResultGroup
      key={group.key}
      heading={group.heading}
      rows={group.rows}
      separated={separated}
      onToggleStar={toggleStar}
    />
  );
  // A search's categories: those it names, then every top one, to narrow
  // the search to (the server's search is fuzzy, so what it found may not be
  // what was meant).
  const categoryMatches =
    !!trimmed && !parent
      ? [
          ...foundCategories,
          ...levelCategories.filter(
            (category) =>
              !foundCategories.some((entry) => entry.slug === category.slug),
          ),
        ]
      : foundCategories;
  // A tier still searching says so in its place, not as the whole list.
  const busy =
    (loading || (foldersOn && foldersQuery.isLoading)) &&
    !productsSearching &&
    !catalogSearching;

  const close = () => {
    onOpenChange(false);
  };

  const reset = () => {
    setSearch("");
    setCategories([]);
  };

  const toggleStar = (row: ResultRow) => {
    // Said once the server has it: a failed request changes nothing.
    row.onToggleStar?.(() =>
      setAnnouncement(
        t(row.starred ? "medication_unstarred" : "medication_starred", {
          name: row.title,
        }),
      ),
    );
  };

  return (
    <Drawer
      open={open}
      onOpenChange={(next) => !next && close()}
      onOpenChangeComplete={(next) => !next && reset()}
    >
      <DrawerContent height="fixed">
        <DrawerHeader showCloseButton className="px-4 pt-2 pb-2">
          <DrawerTitle className="text-lg">{t("add_medication")}</DrawerTitle>
        </DrawerHeader>
        <div className="mx-auto w-full px-4 pb-2">
          <InputGroup>
            <InputGroupAddon>
              <Search aria-hidden="true" />
            </InputGroupAddon>
            <InputGroupInput
              ref={searchRef}
              data-autofocus
              type="search"
              enterKeyHint="search"
              aria-label={t("search_medication")}
              placeholder={
                categories.length
                  ? t("search_in_category", {
                      category: categories.at(-1)?.title,
                    })
                  : source === "catalog"
                    ? t("search_catalog")
                    : source === "starred"
                      ? t("search_starred_medicines")
                      : hasMedications
                        ? t("search_another_medication")
                        : t("search_medication")
              }
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            <InputGroupAddon align="inline-end">
              <Separator
                orientation="vertical"
                className="h-6 data-vertical:self-center"
              />
              <InputGroupButton
                size="icon-sm"
                className="relative"
                aria-label={
                  filterSummary
                    ? `${t("filter_by_category")}: ${filterSummary}`
                    : t("filter_by_category")
                }
                aria-haspopup="dialog"
                onClick={() => setFiltersOpen(true)}
              >
                <ListFilter aria-hidden="true" />
                {categories.length > 0 && (
                  <Indicator
                    variant="filled"
                    tone="primary"
                    size="sm"
                    className="absolute end-2.5 top-2.5"
                  />
                )}
              </InputGroupButton>
            </InputGroupAddon>
          </InputGroup>
          <MedicationSourcePills
            size="lg"
            className="mt-2"
            // Switching keeps the keyboard up while typing.
            keepFocus
            value={source}
            onChange={changeSource}
          />
        </div>
        {filterSummary && (
          <div className="mx-auto flex w-full max-w-lg items-center gap-2 ps-4 pe-2 pb-1">
            <Badge variant="primary" size="lg" className="max-w-full min-w-0">
              <ListFilter data-icon="inline-start" aria-hidden="true" />
              <span className="truncate">
                <span className="sr-only">{t("filter_by_category")}: </span>
                {filterSummary}
              </span>
            </Badge>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="ms-auto shrink-0"
              aria-label={t("clear_filters")}
              onClick={() => {
                setCategories([]);
                // The button goes with the filter; typing carries on.
                searchRef.current?.focus();
              }}
            >
              {t("clear")}
            </Button>
          </div>
        )}
        <DrawerBody ref={bodyRef} className="px-1 pt-0">
          {/* Starred and recent, then the folders (in a category, then its
              medicines). */}
          {pinned.map((group, index) => resultGroup(group, index > 0))}
          {/* What starred and recent matched shows at once; the products
              follow. */}
          {productsSearching && (
            <SearchingLine>{t("searching_products")}</SearchingLine>
          )}
          {folders.length > 0 && (
            <CategoryGroup
              categories={folders}
              separated={pinned.length > 0}
              onPick={(category) =>
                pickCategories([...categories, toStep(category)])
              }
            />
          )}
          {listed.map((group, index) =>
            resultGroup(
              group,
              index > 0 || pinned.length > 0 || folders.length > 0,
            ),
          )}
          {/* The categories a search names, then the catalog's matches. */}
          {categoryMatches.length > 0 && (
            <CategoryGroup
              categories={categoryMatches}
              heading={
                productsNotFound ? t("no_products_look_in_category") : undefined
              }
              separated={pinned.length + listed.length > 0}
              showParent
              onPick={(category) => {
                pickCategories([toStep(category)]);
                // One offered as a place to look keeps the search, now in
                // it; one the search named was the search.
                if (
                  foundCategories.some((entry) => entry.slug === category.slug)
                ) {
                  setSearch("");
                }
              }}
            />
          )}
          {catalogSearching && (
            <SearchingLine>{t("searching_catalog")}</SearchingLine>
          )}
          {fromCatalog.map((group) =>
            resultGroup(
              // The categories above already say no product matched.
              productsNotFound && categoryMatches.length
                ? { ...group, heading: t("from_catalog") }
                : group,
              pinned.length + listed.length + categoryMatches.length > 0,
            ),
          )}
          {/* The list's next page loads once its end shows. */}
          {morePages.hasMore && morePages.failed && !morePages.loadingMore && (
            // Loaded again only when asked.
            <Button
              type="button"
              variant="ghost"
              className="text-destructive mx-auto my-2 flex min-h-11"
              onClick={morePages.loadMore}
            >
              <RotateCcw aria-hidden="true" />
              {t("load_more_failed")}
            </Button>
          )}
          {morePages.hasMore &&
            (!morePages.failed || morePages.loadingMore) && (
              <p
                ref={loadPageRef}
                className="text-muted-foreground flex items-center justify-center gap-2 px-3 py-4 text-sm"
              >
                <Spinner aria-hidden="true" />
                {t("loading_more")}
              </p>
            )}
          {canSearchCatalog && (
            <>
              <Separator className="mx-2 my-1 data-horizontal:w-auto" />
              <Item
                asChild
                size="sm"
                className="text-primary min-h-14 flex-nowrap text-left active:bg-muted"
              >
                <button
                  type="button"
                  onPointerDown={(event) => event.preventDefault()}
                  onClick={() => changeSource("catalog")}
                >
                  <Search aria-hidden="true" className="size-5" />
                  <ItemContent className="min-w-0">
                    <ItemTitle className="line-clamp-none wrap-anywhere text-primary">
                      {t("search_catalog_for", { search: search.trim() })}
                    </ItemTitle>
                  </ItemContent>
                </button>
              </Item>
            </>
          )}
          {busy && (
            <StatusLine>
              <Spinner aria-hidden="true" />
              {t("searching")}
            </StatusLine>
          )}
          {failed && (
            <StatusLine tone="error">{t("something_went_wrong")}</StatusLine>
          )}
          {!busy &&
            !failed &&
            !groups.length &&
            !folders.length &&
            !categoryMatches.length &&
            !productsSearching &&
            !catalogSearching && (
              <StatusLine>
                {search.trim() || source === "products"
                  ? t("no_medicines_match")
                  : source === "starred"
                    ? t("no_starred_medicines")
                    : t("type_to_search_catalog")}
              </StatusLine>
            )}
          <div className="sr-only" role="status" aria-live="polite">
            {announcement}
          </div>
        </DrawerBody>
        <Drawer open={filtersOpen} onOpenChange={setFiltersOpen}>
          <DrawerContent height="child">
            <MobileMedicationFilters
              categories={categories}
              facilityId={facilityId}
              onChange={pickCategories}
              onDone={() => setFiltersOpen(false)}
            />
          </DrawerContent>
        </Drawer>
        {children}
      </DrawerContent>
    </Drawer>
  );
}
