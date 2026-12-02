import {
  keepPreviousData,
  useQueries,
  useQueryClient,
} from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import {
  TreeSelect,
  type TreeSelectNode,
  type TreeSelectPagination,
} from "@/components/ui/tree-select";

import { useInfiniteList } from "@/hooks/useInfiniteList";

import query from "@/Utils/request/query";
import { PaginatedResponse } from "@/Utils/request/types";
import {
  ResourceCategoryRead,
  ResourceCategoryResourceType,
} from "@/types/base/resourceCategory/resourceCategory";
import resourceCategoryApi from "@/types/base/resourceCategory/resourceCategoryApi";
import {
  ActivityDefinitionReadSpec,
  Status,
} from "@/types/emr/activityDefinition/activityDefinition";
import activityDefinitionApi from "@/types/emr/activityDefinition/activityDefinitionApi";

interface ActivityDefinitionTreeSelectProps {
  facilityId: string;
  /** Slugs of the selected activity definitions. */
  value: string[];
  onChange: (slugs: string[]) => void;
  disabled?: boolean;
}

const PAGE_LIMIT = 20;
const RESOURCE_TYPE = ResourceCategoryResourceType.activity_definition;

// Categories and definitions share one tree, so category ids carry a prefix
// that a slug cannot contain.
const CATEGORY_PREFIX = "category:";
const categoryNodeId = (slug: string) => `${CATEGORY_PREFIX}${slug}`;
const categorySlug = (nodeId: string) => nodeId.slice(CATEGORY_PREFIX.length);

interface CategoryLink {
  slug: string;
  title: string;
  parent?: CategoryLink;
}

// The category and its ancestors, root first. The API ends the parent chain
// with an empty object instead of omitting it.
function categoryPath(category?: CategoryLink | null) {
  const path: CategoryLink[] = [];
  for (let current = category; current?.slug; current = current.parent) {
    path.unshift(current);
  }
  return path;
}

interface MutableNode {
  id: string;
  name: string;
  selectable: boolean;
  children: Map<string, MutableNode>;
}

// Each definition sits under its category path, so a search match shows
// where it lives before its categories are expanded. Categories are placed
// first, so a level lists its sub-categories before its definitions.
function buildTree(
  categories: ResourceCategoryRead[],
  definitions: ActivityDefinitionReadSpec[],
) {
  const roots = new Map<string, MutableNode>();
  const place = (
    siblings: Map<string, MutableNode>,
    id: string,
    name: string,
    selectable: boolean,
  ) => {
    let node = siblings.get(id);
    if (!node) {
      node = { id, name, selectable, children: new Map() };
      siblings.set(id, node);
    }
    return node;
  };
  const placePath = (path: CategoryLink[]) => {
    let siblings = roots;
    for (const category of path) {
      siblings = place(
        siblings,
        categoryNodeId(category.slug),
        category.title,
        false,
      ).children;
    }
    return siblings;
  };
  for (const category of categories) placePath(categoryPath(category));
  for (const definition of definitions) {
    place(
      placePath(categoryPath(definition.category)),
      definition.slug,
      definition.title,
      true,
    );
  }
  const toNodes = (nodes: Map<string, MutableNode>): TreeSelectNode[] =>
    Array.from(nodes.values(), (node) => ({
      id: node.id,
      name: node.name,
      selectable: node.selectable,
      // A category can hold definitions without sub-categories, so it stays
      // expandable until its contents are loaded.
      hasChildren: !node.selectable,
      children: toNodes(node.children),
    }));
  return toNodes(roots);
}

interface CategoryContents {
  categories: ResourceCategoryRead[];
  categoryCount: number;
  definitions: ActivityDefinitionReadSpec[];
  definitionCount: number;
  loading: boolean;
  /** The last load failed; the next expand or retry tries again. */
  failed: boolean;
}

const UNLOADED: CategoryContents = {
  categories: [],
  categoryCount: Infinity,
  definitions: [],
  definitionCount: Infinity,
  loading: false,
  failed: false,
};

const hasMoreContents = (contents: CategoryContents = UNLOADED) =>
  contents.categories.length < contents.categoryCount ||
  contents.definitions.length < contents.definitionCount;

// An empty page ends a list even if `count` says otherwise, so an
// inconsistent count cannot request the same page forever.
function appendPage<T>(items: T[], page: PaginatedResponse<T>) {
  return {
    items: [...items, ...page.results],
    count: page.results.length > 0 ? page.count : items.length,
  };
}

// A category's sub-categories and definitions are fetched a page at a time as
// it is expanded. Definitions after the first page wait until every
// sub-category is loaded, so the sub-categories stay on top.
function useCategoryContents(facilityId: string) {
  const queryClient = useQueryClient();
  const inFlight = useRef(new Set<string>());
  const [contents, setContents] = useState<Record<string, CategoryContents>>(
    {},
  );

  const update = (
    slug: string,
    change: (current: CategoryContents) => Partial<CategoryContents>,
  ) =>
    setContents((previous) => {
      const current = previous[slug] ?? UNLOADED;
      return { ...previous, [slug]: { ...current, ...change(current) } };
    });

  const load = async (slug: string) => {
    const current = contents[slug] ?? UNLOADED;
    if (inFlight.current.has(slug) || !hasMoreContents(current)) return;
    inFlight.current.add(slug);
    update(slug, () => ({ loading: true, failed: false }));
    const moreCategories = current.categories.length < current.categoryCount;
    const moreDefinitions =
      current.definitions.length < current.definitionCount &&
      (current.definitionCount === Infinity || !moreCategories);
    try {
      // Settle both, so a page that loaded is kept when the other fails.
      const [categoryResult, definitionResult] = await Promise.allSettled([
        moreCategories
          ? queryClient.query({
              queryKey: [
                "resourceCategories",
                facilityId,
                RESOURCE_TYPE,
                slug,
                current.categories.length,
              ],
              queryFn: query(resourceCategoryApi.list, {
                pathParams: { facilityId },
                queryParams: {
                  resource_type: RESOURCE_TYPE,
                  parent: slug,
                  limit: PAGE_LIMIT,
                  offset: current.categories.length,
                },
              }),
            })
          : undefined,
        moreDefinitions
          ? queryClient.query({
              queryKey: [
                "activityDefinitionTree",
                facilityId,
                slug,
                current.definitions.length,
              ],
              queryFn: query(activityDefinitionApi.listActivityDefinition, {
                pathParams: { facilityId },
                queryParams: {
                  category: slug,
                  status: Status.active,
                  limit: PAGE_LIMIT,
                  offset: current.definitions.length,
                },
              }),
            })
          : undefined,
      ]);
      const categoryPage =
        categoryResult.status === "fulfilled" ? categoryResult.value : null;
      const definitionPage =
        definitionResult.status === "fulfilled" ? definitionResult.value : null;
      update(slug, (latest) => {
        const categories =
          categoryPage && appendPage(latest.categories, categoryPage);
        const definitions =
          definitionPage && appendPage(latest.definitions, definitionPage);
        return {
          ...(categories && {
            categories: categories.items,
            categoryCount: categories.count,
          }),
          ...(definitions && {
            definitions: definitions.items,
            definitionCount: definitions.count,
          }),
          loading: false,
          // A failed list keeps its count, so it loads again on retry. Until
          // then the tree shows a retry button instead of loading on scroll.
          failed:
            categoryResult.status === "rejected" ||
            definitionResult.status === "rejected",
        };
      });
    } finally {
      inFlight.current.delete(slug);
    }
  };

  return { contents, load };
}

/**
 * Picks activity definitions from the facility's category tree. Categories
 * only group definitions, so they expand but can't be picked. Searching
 * matches definitions in every category.
 */
export default function ActivityDefinitionTreeSelect({
  facilityId,
  value,
  onChange,
  disabled,
}: ActivityDefinitionTreeSelectProps) {
  const { t } = useTranslation();
  const [searchText, setSearchText] = useState("");
  const search = searchText.trim();

  const rootCategories = useInfiniteList({
    queryKey: ["resourceCategories", facilityId, RESOURCE_TYPE, "tree"],
    ...query.infinite(resourceCategoryApi.list, {
      pathParams: { facilityId },
      pageSize: PAGE_LIMIT,
      queryParams: { resource_type: RESOURCE_TYPE, parent: "" },
    }),
    enabled: !search,
  });
  const searchResults = useInfiniteList({
    queryKey: ["activityDefinitionTree", facilityId, "search", search],
    ...query.infinite(activityDefinitionApi.listActivityDefinition, {
      pathParams: { facilityId },
      pageSize: PAGE_LIMIT,
      debounceInterval: 500,
      queryParams: { title: search, status: Status.active },
    }),
    enabled: !!search,
    placeholderData: keepPreviousData,
  });
  const { contents, load } = useCategoryContents(facilityId);
  const loaded = Object.values(contents);
  const listedDefinitions = loaded.flatMap((level) => level.definitions);

  // A selected definition that was never listed still needs its name and path.
  const listedSlugs = new Set(listedDefinitions.map(({ slug }) => slug));
  const selectedDefinitions = useQueries({
    queries: value
      .filter((slug) => !listedSlugs.has(slug))
      .map((slug) => ({
        queryKey: ["activity_definition", facilityId, slug],
        queryFn: query(activityDefinitionApi.retrieveActivityDefinition, {
          pathParams: { facilityId, activityDefinitionSlug: slug },
        }),
      })),
    combine: (results) =>
      results.flatMap((result) => (result.data ? [result.data] : [])),
  });

  // The fuzzy search ranks by similarity, so its results are shown as the
  // server returns them rather than filtered by name again.
  const tree = search
    ? buildTree([], searchResults.data?.results ?? [])
    : buildTree(
        [
          ...(rootCategories.data?.results ?? []),
          ...loaded.flatMap((level) => level.categories),
        ],
        [...listedDefinitions, ...selectedDefinitions],
      );

  const root = search ? searchResults : rootCategories;
  const pagination: TreeSelectPagination = {
    hasMore: (parentId) =>
      parentId === null
        ? !!root.hasNextPage
        : !search && hasMoreContents(contents[categorySlug(parentId)]),
    isLoading: (parentId) =>
      parentId === null
        ? root.isFetching || root.isFetchingNextPage
        : !!contents[categorySlug(parentId)]?.loading,
    hasFailed: (parentId) =>
      parentId === null
        ? root.isError && !root.isFetching
        : // Search results don't page by category, as in `hasMore`.
          !search && !!contents[categorySlug(parentId)]?.failed,
    loadMore: (parentId) => {
      if (parentId !== null) void load(categorySlug(parentId));
      // A failed first page has no next page to fetch, so load it again.
      else if (root.isError && !root.isFetchNextPageError) void root.refetch();
      else if (root.hasNextPage && !root.isFetchingNextPage)
        void root.fetchNextPage();
    },
  };

  return (
    <TreeSelect
      mode="multi"
      tree={tree}
      value={value}
      onChange={onChange}
      itemLabel={{
        singular: t("activity_definition").toLowerCase(),
        plural: t("activity_definitions").toLowerCase(),
      }}
      placeholder={t("select_activity_definition")}
      onQueryChange={setSearchText}
      matchCount={search ? searchResults.data?.count : undefined}
      filterTree={false}
      showSelected={false}
      pagination={pagination}
      disabled={disabled}
    />
  );
}
