import { ListFilter, Search, Star, X } from "lucide-react";
import { ReactNode, useId, useState } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerBody,
  DrawerContent,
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
import { ProductKnowledgeBase } from "@/types/inventory/productKnowledge/productKnowledge";

import {
  CategoryStep,
  MedicationResultRow,
  useMedicationSearch,
} from "@/components/Questionnaire/QuestionTypes/useMedicationSearch";
import { MobileMedicationFilters } from "./MobileMedicationFilters";

type ResultRow = MedicationResultRow;

function ResultGroup({
  heading,
  rows,
  onToggleStar,
}: {
  heading: string;
  rows: ResultRow[];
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
      {heading && (
        <FieldTitle id={headingId} className="px-3 pt-3 pb-1">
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
                <ItemTitle className="line-clamp-none">{row.title}</ItemTitle>
                {row.detail && (
                  <ItemDescription className="truncate">
                    {row.detail}
                  </ItemDescription>
                )}
              </ItemContent>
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
 * Search for a medicine to add: one field with its filter button inside, a
 * close button beside it, and whole-row results. Uses the same requests as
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
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const filterSummary = categories.map((step) => step.title).join(" › ");

  const { groups, resultCount, loading, failed } = useMedicationSearch({
    enabled: open,
    search,
    categories,
    facilityId,
    isProductListed,
    isCodeListed,
    onPickProduct,
    onPickCode,
  });

  const close = () => {
    onOpenChange(false);
  };

  const reset = () => {
    setSearch("");
    setCategories([]);
  };

  const toggleStar = (row: ResultRow) => {
    row.onToggleStar?.();
    setAnnouncement(
      t(row.starred ? "medication_unstarred" : "medication_starred", {
        name: row.title,
      }),
    );
  };

  return (
    <Drawer
      open={open}
      onOpenChange={(next) => !next && close()}
      onOpenChangeComplete={(next) => !next && reset()}
    >
      <DrawerContent height="fixed">
        <DrawerTitle className="sr-only">{t("select_medication")}</DrawerTitle>
        <div className="mx-auto flex w-full max-w-lg items-center gap-1 px-4 pt-2 pb-2">
          <InputGroup className="min-w-0 flex-1">
            <InputGroupAddon>
              <Search aria-hidden="true" />
            </InputGroupAddon>
            <InputGroupInput
              data-autofocus
              type="search"
              enterKeyHint="search"
              aria-label={t("search_medication")}
              placeholder={
                categories.length
                  ? t("search_in_category", {
                      category: categories.at(-1)?.title,
                    })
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
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t("close")}
            onClick={close}
          >
            <X aria-hidden="true" />
          </Button>
        </div>
        {filterSummary && (
          <p className="text-muted-foreground mx-auto w-full max-w-lg truncate px-5 pb-1 text-sm">
            {filterSummary}
          </p>
        )}
        <DrawerBody className="px-1 pt-0">
          {groups.map((group) => (
            <ResultGroup
              key={group.key}
              heading={group.heading}
              rows={group.rows}
              onToggleStar={toggleStar}
            />
          ))}
          {loading && (
            <StatusLine>
              <Spinner aria-hidden="true" />
              {t("searching")}
            </StatusLine>
          )}
          {failed && (
            <StatusLine tone="error">{t("something_went_wrong")}</StatusLine>
          )}
          {!loading && !failed && !resultCount && (
            <StatusLine>{t("no_medicines_match")}</StatusLine>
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
              onChange={setCategories}
              onDone={() => setFiltersOpen(false)}
            />
          </DrawerContent>
        </Drawer>
        {children}
      </DrawerContent>
    </Drawer>
  );
}
