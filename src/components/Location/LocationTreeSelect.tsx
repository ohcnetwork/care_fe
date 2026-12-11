import {
  keepPreviousData,
  useQueries,
  useQuery,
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
import { LocationRead } from "@/types/location/location";
import locationApi from "@/types/location/locationApi";

interface LocationValue {
  id: string;
  name: string;
}

type LocationTreeSelectProps<T extends LocationValue> = {
  facilityId: string;
  className?: string;
  /** Lists only active locations. */
  activeOnly?: boolean;
  /** Adds a "My locations" group with the locations of the user's departments. */
  mine?: boolean;
} & (
  | {
      mode: "multi";
      value: T[];
      onChange: (value: (T | LocationRead)[]) => void;
    }
  | {
      mode: "single";
      value: T | null;
      onChange: (value: T | LocationRead | null) => void;
    }
);

interface LocationSource extends LocationValue {
  has_sub_locations?: boolean;
  parent?: LocationSource;
}

interface ChildrenPage {
  items: LocationRead[];
  count: number;
  loading: boolean;
  /** The last load failed; a retry loads the same offset again. */
  failed: boolean;
}

interface MutableNode {
  id: string;
  name: string;
  hasChildren: boolean;
  children: Map<string, MutableNode>;
}

const PAGE_LIMIT = 20;

function getAncestors<L extends { id: string; parent?: L }>(location: L) {
  const ancestors: L[] = [];
  for (let parent = location.parent; parent?.id; parent = parent.parent) {
    ancestors.unshift(parent);
  }
  return ancestors;
}

// Each record is placed under the ancestors that the API nests in `parent`,
// so a deep location shows its path before its siblings are loaded.
function buildTree(locations: LocationSource[]) {
  const roots = new Map<string, MutableNode>();
  const place = (
    siblings: Map<string, MutableNode>,
    id: string,
    name: string,
  ) => {
    let node = siblings.get(id);
    if (!node) {
      node = { id, name, hasChildren: false, children: new Map() };
      siblings.set(id, node);
    }
    return node;
  };
  for (const location of locations) {
    let siblings = roots;
    for (const ancestor of getAncestors(location)) {
      const node = place(siblings, ancestor.id, ancestor.name);
      node.hasChildren = true;
      siblings = node.children;
    }
    const node = place(siblings, location.id, location.name);
    node.hasChildren ||= !!location.has_sub_locations;
  }
  const toNodes = (nodes: Map<string, MutableNode>): TreeSelectNode[] =>
    Array.from(nodes.values(), (node) => ({
      id: node.id,
      name: node.name,
      hasChildren: node.hasChildren,
      children: toNodes(node.children),
    }));
  return toNodes(roots);
}

// Top-level locations, or name matches at any depth while searching.
function useRootLocations(
  facilityId: string,
  search: string,
  status: "active" | undefined,
) {
  return useInfiniteList({
    queryKey: ["location", facilityId, "tree", search, status],
    ...query.infinite(locationApi.list, {
      pathParams: { facility_id: facilityId },
      pageSize: PAGE_LIMIT,
      debounceInterval: search ? 500 : undefined,
      queryParams: search
        ? { mode: "kind", status, name: search }
        : { mode: "kind", status, parent: "" },
    }),
    placeholderData: keepPreviousData,
  });
}

// Children are fetched a page at a time, per parent, as branches are expanded.
function useChildPages(facilityId: string, status: "active" | undefined) {
  const queryClient = useQueryClient();
  const inFlight = useRef(new Set<string>());
  const [pages, setPages] = useState<Record<string, ChildrenPage>>({});

  const update = (
    parentId: string,
    change: (page: ChildrenPage) => Partial<ChildrenPage>,
  ) =>
    setPages((previous) => {
      const page = previous[parentId] ?? {
        items: [],
        count: 0,
        loading: false,
        failed: false,
      };
      return { ...previous, [parentId]: { ...page, ...change(page) } };
    });

  const load = async (parentId: string) => {
    if (inFlight.current.has(parentId)) return;
    const current = pages[parentId];
    if (current && current.items.length >= current.count) return;
    inFlight.current.add(parentId);
    update(parentId, () => ({ loading: true, failed: false }));
    const offset = current?.items.length ?? 0;
    try {
      const result = await queryClient.query({
        queryKey: [
          "location",
          facilityId,
          "children",
          parentId,
          offset,
          status,
        ],
        queryFn: query(locationApi.list, {
          pathParams: { facility_id: facilityId },
          queryParams: {
            mode: "kind",
            status,
            parent: parentId,
            limit: String(PAGE_LIMIT),
            offset: String(offset),
          },
        }),
      });
      update(parentId, (page) => ({
        items: [...page.items, ...result.results],
        count: result.count,
        loading: false,
      }));
    } catch {
      // The count stays, so the retry resumes at the failed offset.
      update(parentId, () => ({ loading: false, failed: true }));
    } finally {
      inFlight.current.delete(parentId);
    }
  };

  return { pages, load };
}

export default function LocationTreeSelect<T extends LocationValue>(
  props: LocationTreeSelectProps<T>,
) {
  const { facilityId, className, activeOnly, mine } = props;
  const value: T[] =
    props.mode === "multi" ? props.value : props.value ? [props.value] : [];
  const { t } = useTranslation();
  const [search, setSearch] = useState("");
  const status = activeOnly ? "active" : undefined;
  const root = useRootLocations(facilityId, search, status);
  const children = useChildPages(facilityId, status);
  const { data: mineLocations } = useQuery({
    queryKey: ["location", facilityId, "mine", status],
    queryFn: query(locationApi.list, {
      pathParams: { facility_id: facilityId },
      queryParams: { mode: "kind", status, mine: true, limit: 100 },
    }),
    enabled: !!mine,
  });

  const records: LocationRead[] = [
    ...(root.data?.results ?? []),
    ...Object.values(children.pages).flatMap((page) => page.items),
    ...(mineLocations?.results ?? []),
  ];

  // A selected location that was never listed still needs its path.
  const known = new Set<string>();
  for (const location of records) {
    known.add(location.id);
    for (const ancestor of getAncestors(location)) known.add(ancestor.id);
  }
  const missingIds = value.map(({ id }) => id).filter((id) => !known.has(id));
  const fetchedLocations = useQueries({
    queries: missingIds.map((id) => ({
      queryKey: ["location", facilityId, "detail", id],
      queryFn: query(locationApi.get, {
        pathParams: { facility_id: facilityId, id },
      }),
    })),
    combine: (results) =>
      results.flatMap((result) => (result.data ? [result.data] : [])),
  });

  // Until its record arrives, a selected location is shown by name alone.
  const fetchedIds = new Set(fetchedLocations.map(({ id }) => id));
  const placeholders = value.filter(
    ({ id }) => !known.has(id) && !fetchedIds.has(id),
  );
  const tree = buildTree([...records, ...fetchedLocations, ...placeholders]);

  // Ancestors come first so a listed record of the same id replaces them.
  const locationsById = new Map<string, T | LocationRead>();
  const loadedLocations = [...records, ...fetchedLocations];
  for (const location of loadedLocations) {
    for (const ancestor of getAncestors(location)) {
      locationsById.set(ancestor.id, ancestor);
    }
  }
  for (const location of loadedLocations) {
    locationsById.set(location.id, location);
  }
  for (const location of value) locationsById.set(location.id, location);

  const pagination: TreeSelectPagination = {
    hasMore: (parentId) => {
      if (parentId === null) return !!root.hasNextPage;
      if (search) return false;
      const page = children.pages[parentId];
      return !page || page.items.length < page.count;
    },
    isLoading: (parentId) =>
      parentId === null
        ? root.isFetching || root.isFetchingNextPage
        : !!children.pages[parentId]?.loading,
    hasFailed: (parentId) =>
      parentId === null
        ? root.isError && !root.isFetching
        : !search && !!children.pages[parentId]?.failed,
    loadMore: (parentId) => {
      if (parentId !== null) void children.load(parentId);
      // A failed first page has no next page to fetch, so load it again.
      else if (root.isError && !root.isFetchNextPageError) void root.refetch();
      else if (root.hasNextPage && !root.isFetchingNextPage)
        void root.fetchNextPage();
    },
  };

  const common = {
    className,
    tree,
    itemLabel: {
      singular: t("location").toLowerCase(),
      plural: t("locations").toLowerCase(),
    },
    onQueryChange: setSearch,
    matchCount: search ? root.data?.count : undefined,
    pagination,
    // Undefined until loaded, so the group is not shown empty.
    assignedIds: mine ? mineLocations?.results.map(({ id }) => id) : undefined,
  };
  const toLocations = (ids: string[]) =>
    ids.flatMap((id) => locationsById.get(id) ?? []);

  return props.mode === "single" ? (
    <TreeSelect
      {...common}
      mode="single"
      showSelectedInTrigger
      placeholder={t("select_location")}
      value={props.value?.id ?? null}
      onChange={(id) =>
        props.onChange(id ? (toLocations([id])[0] ?? null) : null)
      }
    />
  ) : (
    <TreeSelect
      {...common}
      mode="multi"
      placeholder={t("select_locations")}
      value={value.map(({ id }) => id)}
      onChange={(ids) => props.onChange(toLocations(ids))}
    />
  );
}
