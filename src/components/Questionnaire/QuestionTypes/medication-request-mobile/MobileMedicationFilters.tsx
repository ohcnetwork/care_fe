import { cn } from "@/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { DrawerBody } from "@/components/ui/drawer";
import { drawerList } from "@/components/ui/popover-list-styles";
import { Spinner } from "@/components/ui/spinner";

import {
  CategoryStep,
  productCategoriesOptions,
} from "@/components/Questionnaire/QuestionTypes/useMedicationSearch";
import { MobileDrawerHeader } from "./MobileDrawerHeader";
import { MobileOptionList } from "./MobileOptionList";

const ALL = "__all__";
/** A sub-level's first row: its parent category itself, with every medicine
 *  under it. */
const ALL_IN_PARENT = "__all_in_parent__";

/**
 * One level of the product category tree. A category with sub-categories
 * opens them underneath; any other pick is final.
 */
function CategoryLevel({
  facilityId,
  path,
  depth,
  onPick,
}: {
  facilityId: string;
  path: CategoryStep[];
  depth: number;
  /** `final` when nothing narrower is left to pick, so the sheet can close. */
  onPick: (path: CategoryStep[], final: boolean) => void;
}) {
  const { t } = useTranslation();
  const parent = depth === 0 ? undefined : path[depth - 1].slug;
  // Same request (and cache) as the desktop category browser.
  const { data, isLoading, isError } = useQuery(
    productCategoriesOptions(facilityId, parent, true),
  );
  const categories = data?.results ?? [];

  if (isLoading) {
    return (
      <p
        role="status"
        className="text-muted-foreground flex items-center gap-2 py-3 ps-3 text-sm"
      >
        <Spinner aria-hidden="true" />
        {t("loading")}
      </p>
    );
  }
  if (isError) {
    return (
      <p role="alert" className="text-destructive py-3 ps-3 text-sm">
        {t("something_went_wrong")}
      </p>
    );
  }
  if (!categories.length && depth > 0) return null;

  const parentStep = path[depth - 1];
  const picked = path[depth];
  // A picked category with sub-categories is checked as "All in …" under it,
  // not on its own row, which only shows it open.
  const value =
    path.length === depth
      ? depth === 0
        ? ALL
        : ALL_IN_PARENT
      : depth === path.length - 1 && !picked.hasChildren
        ? picked.slug
        : undefined;
  return (
    <MobileOptionList
      label={depth === 0 ? t("categories") : (parentStep?.title ?? "")}
      className={depth > 0 ? "ps-6" : undefined}
      value={value}
      options={[
        depth === 0
          ? { value: ALL, label: t("all_categories") }
          : {
              value: ALL_IN_PARENT,
              label: t("all_in_category", { category: parentStep.title }),
            },
        ...categories.map((category) => {
          const open = picked?.slug === category.slug;
          return {
            value: category.slug,
            label: category.title,
            expanded: open,
            nested: open ? (
              <CategoryLevel
                facilityId={facilityId}
                path={path}
                depth={depth + 1}
                onPick={onPick}
              />
            ) : undefined,
          };
        }),
      ]}
      onSelect={(slug) => {
        if (slug === ALL || slug === ALL_IN_PARENT) {
          return onPick(path.slice(0, depth), true);
        }
        const category = categories.find((entry) => entry.slug === slug);
        if (!category) return;
        onPick(
          [
            ...path.slice(0, depth),
            {
              slug: category.slug,
              title: category.title,
              hasChildren: category.has_children,
            },
          ],
          !category.has_children,
        );
      }}
    />
  );
}

interface MobileMedicationFiltersProps {
  /** From the top category to the picked one; empty means every medicine. */
  categories: CategoryStep[];
  facilityId?: string;
  onChange: (categories: CategoryStep[]) => void;
  onDone: () => void;
}

/**
 * The desktop picker's "/" filter in one sheet: the product categories, the
 * picked one opening its sub-categories underneath. Single choice, so a final
 * pick applies and closes the sheet: no Done to press.
 */
export function MobileMedicationFilters({
  categories,
  facilityId,
  onChange,
  onDone,
}: MobileMedicationFiltersProps) {
  const { t } = useTranslation();
  const pick = (path: CategoryStep[], final: boolean) => {
    onChange(path);
    if (final) onDone();
  };
  return (
    <>
      <MobileDrawerHeader
        title={t("filter_by_category")}
        description={t("filter_by_category_description")}
        showCloseButton
      />
      <DrawerBody className={cn(drawerList, "pt-0")}>
        {facilityId && (
          <CategoryLevel
            facilityId={facilityId}
            path={categories}
            depth={0}
            onPick={pick}
          />
        )}
      </DrawerBody>
    </>
  );
}
