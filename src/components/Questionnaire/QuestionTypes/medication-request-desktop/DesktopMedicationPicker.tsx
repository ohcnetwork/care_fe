import { useQuery } from "@tanstack/react-query";
import {
  ChevronLeft,
  ChevronRight,
  Folder,
  List,
  ListFilter,
  Plus,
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
import { useTranslation } from "react-i18next";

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
} from "@/components/ui/combobox";
import { InputGroupAddon, InputGroupButton } from "@/components/ui/input-group";
import { Spinner } from "@/components/ui/spinner";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

import { isBusyElsewhere } from "@/components/Questionnaire/QuestionTypes/isBusyElsewhere";
import {
  CategoryStep,
  MedicationResultRow,
  productCategoriesOptions,
  useMedicationSearch,
} from "@/components/Questionnaire/QuestionTypes/useMedicationSearch";

import { Code } from "@/types/base/code/code";
import { ProductKnowledgeBase } from "@/types/inventory/productKnowledge/productKnowledge";

const CATEGORY = "category:";
/** While browsing a category's sub-categories: list the category itself. */
const SHOW_ALL = "show-all";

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
    <div className="flex items-center gap-1.5 border-b p-2 text-sm font-medium">
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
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
 * The search that adds a medicine, over one list of every medicine. "/" (or
 * the filter button) browses the product categories; each picked category is
 * a chip that narrows the list, Backspace takes the last one off. ⌥/Alt+F
 * stars the highlighted medicine.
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

  const { groups, resultCount, loading, failed } = useMedicationSearch({
    enabled: open && !browsing,
    search,
    categories: path,
    facilityId,
    isProductListed,
    isCodeListed,
    onPickProduct,
    onPickCode,
  });

  // Children of the deepest picked category (or the top level).
  const parent = path.at(-1);
  const categoriesQuery = useQuery(
    productCategoriesOptions(facilityId, parent?.slug, open && browsing),
  );
  const filterSearch = search.replace(/^\/+/, "").trim().toLowerCase();
  const categories = (categoriesQuery.data?.results ?? []).filter(
    (category) =>
      !filterSearch || category.title.toLowerCase().includes(filterSearch),
  );

  const rowsByKey = useMemo(() => {
    const map = new Map<string, MedicationResultRow>();
    groups.forEach((group) =>
      group.rows.forEach((row) => map.set(row.key, row)),
    );
    return map;
  }, [groups]);

  const items: PickerGroup[] = browsing
    ? [
        {
          value: "categories",
          items: [
            ...(parent && !filterSearch ? [SHOW_ALL] : []),
            ...categories.map((category) => `${CATEGORY}${category.slug}`),
          ],
        },
      ]
    : groups.map((group) => ({
        value: group.key,
        heading: group.heading,
        items: group.rows.map((row) => row.key),
      }));

  // ─── Filters ────────────────────────────────────────────────────────────
  /** "/": the categories under the picked one (or the top ones). */
  const openFilters = () => {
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
    setBrowsing(true);
    setSearch("/");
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
    if (value.startsWith(CATEGORY)) {
      const slug = value.slice(CATEGORY.length);
      const category = categories.find((entry) => entry.slug === slug);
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
      // Keep browsing into a category that has its own categories.
      if (category.has_children) setSearch("/");
      else closeFilters();
      return;
    }
    const row = rowsByKey.get(value);
    if (!row) return;
    row.onPick();
    setSearch("");
  };

  const toggleStar = (row: MedicationResultRow) => {
    if (!row.onToggleStar) return;
    row.onToggleStar();
    setAnnouncement(
      t(row.starred ? "medication_unstarred" : "medication_starred", {
        name: row.title,
      }),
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

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const value = event.currentTarget.value;
    // ⌥F / Alt+F stars the highlighted medicine.
    if (
      event.altKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      event.code === "KeyF"
    ) {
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
          // The end keeps room for the "In list" badge and the star.
          className={cn(
            // The default list row, as in the diagnosis list: 48px to tap
            // on a phone, 40px from md.
            "min-h-12 flex-1 gap-3 py-1.5 ps-3 md:min-h-10",
            row.listed ? "pe-30 sm:pe-36" : "pe-12",
          )}
        >
          <span className="flex min-w-0 flex-1 flex-col items-start gap-0.5">
            <span className="w-full truncate text-sm font-medium">
              {row.title}
            </span>
            {row.detail && (
              <span className="text-muted-foreground w-full truncate text-xs">
                {row.detail}
              </span>
            )}
          </span>
          {row.listed && <span className="sr-only">{t("in_list")}</span>}
        </ComboboxItem>
        {row.listed && (
          <Badge
            variant="neutral"
            size="sm"
            aria-hidden="true"
            className="pointer-events-none absolute end-10 sm:end-14"
          >
            {t("in_list")}
          </Badge>
        )}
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

  const renderCategory = (value: string) => {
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
    const category = categories.find(
      (entry) => `${CATEGORY}${entry.slug}` === value,
    );
    if (!category) return null;
    return (
      <ComboboxItem
        key={value}
        value={value}
        className="min-h-12 gap-3 md:min-h-10"
      >
        <Folder aria-hidden="true" className="text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate">{category.title}</span>
        {category.has_children && (
          <ChevronRight aria-hidden="true" className="text-muted-foreground" />
        )}
      </ComboboxItem>
    );
  };

  const status = browsing
    ? categoriesQuery.isLoading
      ? "loading"
      : categoriesQuery.isError
        ? "error"
        : !categories.length
          ? "no_categories"
          : null
    : loading
      ? "searching"
      : failed
        ? "error"
        : !resultCount
          ? "none"
          : null;

  const statusText = {
    no_categories: t("no_categories_match"),
    loading: t("loading"),
    searching: t("searching"),
    error: t("something_went_wrong"),
    none: t("no_medicines_match"),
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
        if (value === "/" && !browsing) setBrowsing(true);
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
          aria-keyshortcuts="Alt+F"
          placeholder={
            !open
              ? placeholder
              : path.length
                ? t("search_in_category", { category: path.at(-1)?.title })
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
            label={t("back_to_categories")}
            title={pathTitle}
            onBack={() => removeCategory(path.length - 1)}
          />
        )}
        <ComboboxList
          id={listId}
          showScrollbar
          // Up to 24rem tall, as the diagnosis list.
          className="max-h-96 min-h-0"
        >
          {(group: PickerGroup) => (
            <ComboboxGroup key={group.value} items={group.items}>
              {group.heading && (
                <ComboboxLabel className="flex min-h-8 items-center px-2 py-0 text-xs font-medium text-muted-foreground">
                  {group.heading}
                </ComboboxLabel>
              )}
              <ComboboxCollection>
                {(value: string) =>
                  browsing ? renderCategory(value) : renderRow(value)
                }
              </ComboboxCollection>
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
        <div className="sr-only" role="status" aria-live="polite">
          {announcement}
        </div>
      </ComboboxContent>
    </Combobox>
  );
}
