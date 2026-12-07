import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { useValueSetPreferences } from "@/components/Questionnaire/useValueSetPreferences";
import { useValueSetSearchResults } from "@/components/Questionnaire/useValueSetSearchResults";

import { Code, CodeConceptMinimal } from "@/types/base/code/code";
import resourceCategoryApi from "@/types/base/resourceCategory/resourceCategoryApi";
import {
  ProductKnowledgeBase,
  ProductKnowledgeStatus,
} from "@/types/inventory/productKnowledge/productKnowledge";
import productKnowledgeApi from "@/types/inventory/productKnowledge/productKnowledgeApi";
import mutate from "@/Utils/request/mutate";
import query from "@/Utils/request/query";

export const MEDICATION_SYSTEM = "system-medication";

export interface CategoryStep {
  slug: string;
  title: string;
  /** Whether it has sub-categories, whose products it also lists. */
  hasChildren: boolean;
}

export interface MedicationResultRow {
  key: string;
  title: string;
  detail?: string;
  /** Already in the request. */
  listed: boolean;
  starred: boolean;
  onToggleStar?: () => void;
  onPick: () => void;
}

export interface MedicationResultGroup {
  key: string;
  /** Empty for the one list of a category. */
  heading: string;
  rows: MedicationResultRow[];
}

interface UseMedicationSearchOptions {
  enabled: boolean;
  search: string;
  /** From the top category to the picked one; empty means every medicine. */
  categories: CategoryStep[];
  facilityId?: string;
  isProductListed: (product: ProductKnowledgeBase) => boolean;
  isCodeListed: (code: Code) => boolean;
  onPickProduct: (product: ProductKnowledgeBase) => void;
  onPickCode: (code: Code) => void;
}

type FavoriteList = "favorites" | "recent";

const asList = (
  data:
    ProductKnowledgeBase[] | { results?: ProductKnowledgeBase[] } | undefined,
) => (Array.isArray(data) ? data : (data?.results ?? []));

/**
 * One list of every medicine: the facility's products and those of the whole
 * deployment, and, once something is typed, the medication value set. The
 * starred and recently used medicines come first. A category narrows the
 * list to its products (and those of its sub-categories).
 */
export function useMedicationSearch({
  enabled,
  search,
  categories,
  facilityId,
  isProductListed,
  isCodeListed,
  onPickProduct,
  onPickCode,
}: UseMedicationSearchOptions) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const trimmed = search.trim();
  const lower = trimmed.toLowerCase();
  const category = categories.at(-1);

  // ─── Products: the facility's and the deployment's ─────────────────────
  // The API's include_children matches the products of a category's
  // sub-categories only, not those filed in the category itself: a category
  // with sub-categories takes both requests.
  const productsQueryOptions = (scope: "category" | "children") => ({
    queryKey: [
      "productKnowledge",
      "medication-search",
      facilityId,
      category?.slug,
      scope,
      trimmed,
    ],
    queryFn: query.debounced(productKnowledgeApi.listProductKnowledge, {
      queryParams: {
        facility: facilityId,
        limit: 100,
        offset: 0,
        status: ProductKnowledgeStatus.active,
        include_instance: true,
        ...(trimmed && { alternate_names: trimmed }),
        ...(category && { category: category.slug }),
        ...(scope === "children" && { include_children: true }),
      },
    }),
  });
  const productsQuery = useQuery({
    ...productsQueryOptions("category"),
    enabled,
  });
  const childProductsQuery = useQuery({
    ...productsQueryOptions("children"),
    enabled: enabled && !!category?.hasChildren,
  });
  const productQueries = category?.hasChildren
    ? [productsQuery, childProductsQuery]
    : [productsQuery];

  // Starred and recent products. A product's list is kept per its own
  // facility, so the deployment's products are listed without one.
  const productList = (list: FavoriteList, withFacility: boolean) => ({
    queryKey: [
      "productKnowledge",
      "favorite-list",
      list,
      withFacility ? facilityId : null,
    ],
    queryFn: query(productKnowledgeApi.listFavorites, {
      queryParams: {
        favorite_list: list,
        ...(withFacility && { facility: facilityId }),
      },
      silent: true,
    }),
    enabled: enabled && (!withFacility || !!facilityId),
  });
  const starredHere = useQuery(productList("favorites", true));
  const starredShared = useQuery(productList("favorites", false));
  const recentHere = useQuery(productList("recent", true));
  const recentShared = useQuery(productList("recent", false));
  const starredProducts = [
    ...asList(starredHere.data),
    ...asList(starredShared.data),
  ];
  const recentProducts = [
    ...asList(recentHere.data),
    ...asList(recentShared.data),
  ];

  const productListMutation = useMutation({
    mutationFn: ({
      product,
      list,
      remove,
    }: {
      product: ProductKnowledgeBase;
      list: FavoriteList;
      remove?: boolean;
    }) =>
      mutate(
        remove
          ? productKnowledgeApi.removeFavorite
          : productKnowledgeApi.addFavorite,
        {
          pathParams: { slug: product.slug },
          queryParams: { facility: facilityId },
          silent: list === "recent",
        },
      )({ favorite_list: list }),
    onSuccess: (_, { list }) =>
      queryClient.invalidateQueries({
        queryKey: ["productKnowledge", "favorite-list", list],
      }),
  });

  // ─── The medication value set: codes have no category ──────────────────
  const codeSystem = enabled && !category ? MEDICATION_SYSTEM : "";
  const { searchQuery, valuesetId } = useValueSetSearchResults({
    system: codeSystem,
    facilityId,
    count: 10,
    search: trimmed,
    searchPostFix: " clinical drug",
  });
  const {
    favouritesQuery,
    recentsQuery,
    addFavouriteMutation,
    removeFavouriteMutation,
    addRecentMutation,
    canMutatePreferences,
  } = useValueSetPreferences({
    system: codeSystem,
    facilityId,
    valuesetId,
  });
  const starredCodes = codeSystem ? (favouritesQuery.data ?? []) : [];
  const recentCodes = codeSystem ? (recentsQuery.data ?? []) : [];

  // ─── Rows ────────────────────────────────────────────────────────────────
  const productMatches = (product: ProductKnowledgeBase) =>
    !lower ||
    product.name.toLowerCase().includes(lower) ||
    product.names?.some((entry) => entry.name.toLowerCase().includes(lower));
  const codeMatches = (option: CodeConceptMinimal) =>
    !lower ||
    !!option.display?.toLowerCase().includes(lower) ||
    option.code.toLowerCase().includes(lower);

  const productRow = (product: ProductKnowledgeBase): MedicationResultRow => {
    const starred = starredProducts.some((entry) => entry.id === product.id);
    return {
      key: `product:${product.id}`,
      title: product.name,
      detail: product.category?.title,
      listed: isProductListed(product),
      starred,
      onToggleStar: () =>
        productListMutation.mutate({
          product,
          list: "favorites",
          remove: starred,
        }),
      onPick: () => {
        productListMutation.mutate({ product, list: "recent" });
        onPickProduct(product);
      },
    };
  };

  const codeRow = (option: CodeConceptMinimal): MedicationResultRow => {
    const code: Code = {
      code: option.code,
      display: option.display ?? "",
      system: option.system ?? "",
    };
    const starred = starredCodes.some((entry) => entry.code === option.code);
    return {
      key: `code:${option.code}`,
      title: option.display ?? option.code,
      listed: isCodeListed(code),
      starred,
      onToggleStar: canMutatePreferences
        ? () =>
            (starred ? removeFavouriteMutation : addFavouriteMutation).mutate(
              option,
            )
        : undefined,
      onPick: () => {
        if (canMutatePreferences) addRecentMutation.mutate(option);
        onPickCode(code);
      },
    };
  };

  const products = productQueries.flatMap((entry) => entry.data?.results ?? []);
  const codesOn = !!codeSystem && !!trimmed;
  const codes = codesOn ? (searchQuery.data?.results ?? []) : [];

  const allRows = [...products.map(productRow), ...codes.map(codeRow)];
  // In a category, its medicines only: the header already names it.
  let groups: MedicationResultGroup[] = category
    ? [{ key: "all", heading: "", rows: allRows }]
    : [
        {
          key: "starred",
          heading: t("your_starred_list"),
          rows: [
            ...starredProducts.filter(productMatches).map(productRow),
            ...starredCodes.filter(codeMatches).map(codeRow),
          ],
        },
        {
          key: "recent",
          heading: t("recently_used_items"),
          rows: [
            ...recentProducts.filter(productMatches).map(productRow),
            ...recentCodes.filter(codeMatches).map(codeRow),
          ],
        },
        { key: "all", heading: t("all_medications"), rows: allRows },
      ];

  // A medicine shows once, in the first group that has it.
  const seen = new Set<string>();
  groups = groups
    .map((group) => ({
      ...group,
      rows: group.rows.filter((row) => {
        if (seen.has(row.key)) return false;
        seen.add(row.key);
        return true;
      }),
    }))
    .filter((group) => group.rows.length > 0);

  const resultCount = groups.reduce((sum, group) => sum + group.rows.length, 0);
  const fetching =
    productQueries.some((entry) => entry.isFetching) ||
    (codesOn && searchQuery.isFetching);
  const loading = fetching && !resultCount;
  const failed =
    !fetching &&
    !resultCount &&
    (productQueries.some((entry) => entry.isError) ||
      (codesOn && searchQuery.isError));

  return { groups, resultCount, loading, failed };
}

/** One level of the facility's product categories (the same cache everywhere). */
export function productCategoriesOptions(
  facilityId: string | undefined,
  parent: string | undefined,
  enabled: boolean,
) {
  return {
    queryKey: [
      "resourceCategories",
      facilityId,
      "product_knowledge",
      parent,
      "",
    ],
    queryFn: query(resourceCategoryApi.list, {
      pathParams: { facilityId: facilityId ?? "" },
      queryParams: { resource_type: "product_knowledge", parent: parent ?? "" },
    }),
    enabled: enabled && !!facilityId,
  };
}
