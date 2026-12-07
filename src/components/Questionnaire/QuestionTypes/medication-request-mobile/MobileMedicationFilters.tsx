import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { DrawerBody } from "@/components/ui/drawer";
import { Spinner } from "@/components/ui/spinner";

import {
  CategoryStep,
  productCategoriesOptions,
} from "@/components/Questionnaire/QuestionTypes/useMedicationSearch";
import { MobileDrawerHeader } from "./MobileDrawerHeader";
import { MobileOptionList } from "./MobileOptionList";
import { MobilePickFooter } from "./MobilePickFooter";

const ALL = "__all__";

/** One level of the product category tree; the picked one opens its children. */
function CategoryLevel({
  facilityId,
  path,
  depth,
  onChange,
}: {
  facilityId: string;
  path: CategoryStep[];
  depth: number;
  onChange: (path: CategoryStep[]) => void;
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

  const picked = path[depth];
  const isLast = depth === path.length - 1;
  return (
    <MobileOptionList
      label={depth === 0 ? t("categories") : (path[depth - 1]?.title ?? "")}
      className={depth > 0 ? "ps-6" : undefined}
      value={
        depth === 0 && !path.length ? ALL : isLast ? picked?.slug : undefined
      }
      options={[
        ...(depth === 0 ? [{ value: ALL, label: t("all_categories") }] : []),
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
                onChange={onChange}
              />
            ) : undefined,
          };
        }),
      ]}
      onSelect={(slug) => {
        if (slug === ALL) return onChange([]);
        const category = categories.find((entry) => entry.slug === slug);
        if (!category) return;
        onChange([
          ...path.slice(0, depth),
          {
            slug: category.slug,
            title: category.title,
            hasChildren: category.has_children,
          },
        ]);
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
 * picked one opening its sub-categories underneath.
 */
export function MobileMedicationFilters({
  categories,
  facilityId,
  onChange,
  onDone,
}: MobileMedicationFiltersProps) {
  const { t } = useTranslation();
  return (
    <>
      <MobileDrawerHeader
        title={t("filter_by_category")}
        description={t("filter_by_category_description")}
      />
      <DrawerBody className="pt-0">
        {facilityId && (
          <CategoryLevel
            facilityId={facilityId}
            path={categories}
            depth={0}
            onChange={onChange}
          />
        )}
      </DrawerBody>
      <MobilePickFooter
        status={
          categories.map((step) => step.title).join(" › ") ||
          t("all_categories")
        }
        onClear={() => onChange([])}
        clearDisabled={!categories.length}
        onDone={onDone}
      />
    </>
  );
}
