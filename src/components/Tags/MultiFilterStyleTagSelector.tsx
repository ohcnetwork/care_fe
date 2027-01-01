import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ChevronRight,
  Plus,
  SearchIcon,
  Space,
  Tag as TagIcon,
} from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";

import TagBadge from "@/components/Tags/TagBadge";
import TagColorDot from "@/components/Tags/TagColorDot";
import { TagExpiryLabel } from "@/components/Tags/TagExpiryLabel";
import { TagExpiryStep } from "@/components/Tags/TagExpiryStep";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

import query from "@/Utils/request/query";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import {
  drawerList,
  drawerListGroup,
  drawerListHeader,
  drawerListRow,
  popoverList,
  popoverListGroup,
  popoverListHeader,
  popoverListItem,
  popoverListLabel,
} from "@/components/ui/popover-list-styles";
import {
  TagConfig,
  TagExpiryOffset,
  TagResource,
} from "@/types/emr/tagConfig/tagConfig";
import tagConfigApi from "@/types/emr/tagConfig/tagConfigApi";

interface MultiFilterStyleTagSelectorProps {
  selected: TagConfig[];
  /** `expiryOffset` is the custom expiry chosen for the tag being added. */
  onChange: (tags: TagConfig[], expiryOffset?: TagExpiryOffset) => void;
  resource: TagResource;
  facilityId?: string;
  className?: string;
  disabled?: boolean;
  isTagMutationInProgress?: boolean;
  trigger?: React.ReactNode;
  align?: "start" | "end";
  /** Ask for an expiry when adding tags whose config allows changing it. */
  allowCustomExpiry?: boolean;
}

// Clean, minimal tag selector matching multi-filter design
export function MultiFilterStyleTagSelector({
  selected,
  onChange,
  facilityId,
  resource,
  className,
  disabled = false,
  isTagMutationInProgress = false,
  trigger,
  align = "start",
  allowCustomExpiry = false,
}: MultiFilterStyleTagSelectorProps) {
  const [open, setOpen] = useState(false);
  const [groupPopoverOpen, setGroupPopoverOpen] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [childDrawerOpen, setChildDrawerOpen] = useState(false);
  const [selectedGroup, setSelectedGroup] = useState<TagConfig | null>(null);
  const [expiryTag, setExpiryTag] = useState<TagConfig | null>(null);
  const isMobile = useIsMobile();
  const { t } = useTranslation();

  // Fetch top-level tags (both instance and facility tags in one call)
  const { data: rootTags, isLoading: isLoadingRoot } = useQuery({
    queryKey: ["tags", resource, search, facilityId],
    queryFn: query.debounced(tagConfigApi.list, {
      queryParams: {
        resource,
        status: "active",
        ...(search ? { display: search } : { parent_is_null: true }),
        ...(facilityId && { facility: facilityId }),
      },
    }),
    enabled: open || mobileDrawerOpen,
  });

  // Fetch children for active group popover (both instance and facility tags in one call)
  const { data: childTags, isLoading: isLoadingChildren } = useQuery({
    queryKey: [
      "tags",
      resource,
      "parent",
      groupPopoverOpen || selectedGroup?.id,
      facilityId,
    ],
    queryFn: query(tagConfigApi.list, {
      queryParams: {
        resource,
        parent: groupPopoverOpen || selectedGroup?.id,
        status: "active",
        ...(facilityId && { facility: facilityId }),
      },
    }),
    enabled:
      (open && !!groupPopoverOpen) || (childDrawerOpen && !!selectedGroup),
  });

  const isSelected = (tag: TagConfig) => selected.some((t) => t.id === tag.id);

  // The search is sent to the server for the lists below, so selected tags,
  // which come from the parent, are matched here on their own and group name.
  const searchTerm = search.trim().toLowerCase();
  const visibleSelected = searchTerm
    ? selected.filter((tag) =>
        [tag.display, tag.parent?.display].some((name) =>
          name?.toLowerCase().includes(searchTerm),
        ),
      )
    : selected;

  const addTag = (tag: TagConfig, expiryOffset?: TagExpiryOffset) => {
    // If tag has a parent, enforce single selection per group
    const parentId =
      tag.parent && typeof tag.parent === "object" && "id" in tag.parent
        ? tag.parent.id
        : undefined;

    const alreadySelectedInGroup = selected.find(
      (t) =>
        t.parent &&
        typeof t.parent === "object" &&
        "id" in t.parent &&
        t.parent.id === parentId,
    );

    onChange(
      [...selected.filter((t) => t.id !== alreadySelectedInGroup?.id), tag],
      expiryOffset,
    );
  };

  // Select/deselect tag
  const isBusy = disabled || isTagMutationInProgress;

  const handleSelect = (tag: TagConfig) => {
    // One tag change at a time: concurrent add/remove requests can race.
    if (isBusy) return;
    if (isSelected(tag)) {
      onChange(selected.filter((t) => t.id !== tag.id));
    } else if (allowCustomExpiry && tag.expiry_metadata?.modification_allowed) {
      // Pick the expiry in the main menu/drawer before applying the tag
      setGroupPopoverOpen(null);
      setChildDrawerOpen(false);
      setSelectedGroup(null);
      setExpiryTag(tag);
    } else {
      addTag(tag);
    }
  };

  const handleOpenChange = (isOpen: boolean) => {
    if (isOpen && isBusy) return;
    if (!isOpen) setExpiryTag(null);
    if (isMobile) {
      setMobileDrawerOpen(isOpen);
    } else {
      setOpen(isOpen);
    }
  };

  const expiryStep = expiryTag && (
    <TagExpiryStep
      key={expiryTag.id}
      tag={expiryTag}
      onBack={() => setExpiryTag(null)}
      onApply={(expiryOffset) => {
        addTag(expiryTag, expiryOffset);
        setExpiryTag(null);
      }}
    />
  );

  const handleMobileGroupClick = (group: TagConfig) => {
    setSelectedGroup(group);
    setChildDrawerOpen(true);
  };

  const handleMobileBack = () => {
    setChildDrawerOpen(false);
    setSelectedGroup(null);
  };

  const otherTags = rootTags?.results
    ? rootTags.results.filter((tag) => !tag.has_children && !isSelected(tag))
    : [];

  const groupTags = rootTags?.results
    ? rootTags.results.filter((tag) => tag.has_children)
    : [];

  const renderTagName = (tag: TagConfig, showParent = true) => (
    <span className="flex min-w-0 flex-1 items-center gap-2">
      <TagColorDot tag={tag} fallbackColorClass="border-blue-300 bg-blue-100" />
      <span className="min-w-0 flex-1 whitespace-normal wrap-break-word">
        {showParent && tag.parent && (
          <span className="text-muted-foreground">
            {tag.parent.display}{" "}
            <ChevronRight
              aria-hidden="true"
              className="me-1 inline size-3 align-middle"
            />
          </span>
        )}
        {tag.display}
      </span>
      <TagExpiryLabel tag={tag} />
    </span>
  );

  const groupBadge = (
    <Badge variant="secondary" size="sm" className="shrink-0">
      {t("group")}
    </Badge>
  );

  const listStatus = (message: string, loading = false) => (
    <div
      role="status"
      className="flex items-center justify-center gap-2 px-2 py-6 text-sm text-muted-foreground"
    >
      {loading && <Spinner className="size-4 animate-spin" />}
      {message}
    </div>
  );

  const searchField = (
    props: React.ComponentProps<typeof Input> & { "data-autofocus"?: boolean },
  ) => (
    <div className="relative">
      <SearchIcon
        aria-hidden="true"
        className="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        placeholder={t("search_tags")}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className="ps-8"
        {...props}
      />
    </div>
  );

  const mobileRow = cn(
    drawerListRow,
    "flex w-full cursor-pointer items-center gap-3 rounded-sm py-1.5 text-sm font-normal hover:bg-accent",
  );

  const renderMobileTagList = (tags: TagConfig[]) =>
    tags.map((tag) =>
      tag.has_children ? (
        <Button
          key={tag.id}
          type="button"
          variant="ghost"
          className={cn(mobileRow, "h-auto justify-between")}
          onClick={() => handleMobileGroupClick(tag)}
        >
          <span className="min-w-0 truncate">{tag.display}</span>
          <span className="flex shrink-0 items-center gap-2">
            {groupBadge}
            <ChevronRight
              aria-hidden="true"
              className="size-4 text-muted-foreground"
            />
          </span>
        </Button>
      ) : (
        <Label key={tag.id} className={mobileRow}>
          <Checkbox
            checked={isSelected(tag)}
            onCheckedChange={() => handleSelect(tag)}
          />
          {renderTagName(tag)}
        </Label>
      ),
    );

  const triggerButton = trigger ? (
    trigger
  ) : (
    <Button
      variant="outline"
      className={cn(
        "h-10 w-full border border-strong-border text-placeholder-foreground font-normal shadow-none! inset-shadow-none! px-2.5",
        selected.length > 0 &&
          "border-blue-300 bg-blue-50 h-auto min-h-12 md:min-h-10 py-1",
        className,
      )}
      disabled={isBusy}
    >
      <div className="flex items-center w-full min-w-0 gap-2">
        {isTagMutationInProgress ? (
          <Spinner className="size-3 animate-spin" />
        ) : selected.length > 0 ? (
          <TagIcon className="size-3" />
        ) : (
          <Plus className="size-3" />
        )}

        <div className="min-w-0">
          {isTagMutationInProgress ? (
            <span>{t("updating_tags")}</span>
          ) : selected.length > 0 ? (
            <div className="flex flex-wrap w-full min-w-0 gap-1 overflow-hidden">
              {selected.slice(0, 3).map((tag) => (
                <TagBadge
                  key={tag.id}
                  tag={tag}
                  className="text-blue-900 break-words whitespace-normal bg-blue-100 border-blue-300 overflow-wrap-anywhere"
                />
              ))}
              {selected.length > 3 && (
                <Badge className="text-gray-900 bg-gray-100 border-gray-300 shrink-0">
                  +{selected.length - 3} {t("more")}
                </Badge>
              )}
            </div>
          ) : (
            <span>{t("add_tags")}</span>
          )}
        </div>
      </div>
    </Button>
  );

  return (
    <>
      {isMobile ? (
        <>
          <Drawer open={mobileDrawerOpen} onOpenChange={handleOpenChange}>
            <DrawerTrigger asChild disabled={isBusy}>
              {triggerButton}
            </DrawerTrigger>
            <DrawerContent height="fixed">
              <DrawerHeader showCloseButton className={drawerListHeader}>
                <DrawerTitle>{t("manage_tags")}</DrawerTitle>
              </DrawerHeader>
              {expiryStep}
              <div
                className={cn(
                  "flex min-h-0 flex-1 flex-col",
                  expiryTag && "hidden",
                )}
              >
                <div className={popoverListHeader}>
                  {searchField({ "data-autofocus": true })}
                </div>
                <div
                  className={cn(popoverList, drawerList, "min-h-0 flex-1 py-0")}
                >
                  {visibleSelected.length > 0 && (
                    <div className={drawerListGroup}>
                      <div className={popoverListLabel}>
                        {t("selected_tags")}
                      </div>
                      {visibleSelected.map((tag) => (
                        <Label key={tag.id} className={mobileRow}>
                          <Checkbox
                            checked
                            onCheckedChange={() => handleSelect(tag)}
                          />
                          {renderTagName(tag)}
                        </Label>
                      ))}
                    </div>
                  )}
                  {isLoadingRoot ? (
                    listStatus(t("loading"), true)
                  ) : !rootTags?.results?.length ? (
                    listStatus(t("no_tags_group"))
                  ) : (
                    <>
                      {groupTags.length > 0 && (
                        <div className={drawerListGroup}>
                          <div className={popoverListLabel}>
                            {t("tag_groups")}
                          </div>
                          {renderMobileTagList(groupTags)}
                        </div>
                      )}
                      {otherTags.length > 0 && (
                        <div className={drawerListGroup}>
                          <div className={popoverListLabel}>
                            {t("other_tags")}
                          </div>
                          {renderMobileTagList(otherTags)}
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            </DrawerContent>
          </Drawer>

          {/* A group's tags, over the list: Back returns to it. */}
          <Drawer open={childDrawerOpen} onOpenChange={setChildDrawerOpen}>
            <DrawerContent height="child">
              <DrawerHeader
                className={cn(
                  drawerListHeader,
                  "justify-start border-b border-border ps-2 md:ps-2",
                )}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={t("back")}
                    onClick={handleMobileBack}
                  >
                    <ArrowLeft aria-hidden="true" />
                  </Button>
                  <DrawerTitle className="min-w-0 truncate">
                    {selectedGroup?.display}
                  </DrawerTitle>
                </div>
              </DrawerHeader>

              <div className={cn(popoverList, drawerList, "min-h-0 flex-1")}>
                {isLoadingChildren
                  ? listStatus(t("loading"), true)
                  : childTags?.results?.length
                    ? childTags.results.map((childTag) => (
                        <Label key={childTag.id} className={mobileRow}>
                          <Checkbox
                            checked={isSelected(childTag)}
                            onCheckedChange={() => handleSelect(childTag)}
                          />
                          {renderTagName(childTag, false)}
                        </Label>
                      ))
                    : listStatus(t("no_tags"))}
              </div>
            </DrawerContent>
          </Drawer>
        </>
      ) : (
        <DropdownMenu open={open} onOpenChange={handleOpenChange}>
          <DropdownMenuTrigger asChild disabled={isBusy}>
            {triggerButton}
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="flex w-[calc(100vw)] max-w-[calc(100vw-3rem)] flex-col overflow-hidden p-0 sm:max-w-xs"
            align={align}
          >
            {expiryStep}
            <div
              className={cn(
                "flex min-h-0 flex-1 flex-col",
                expiryTag && "hidden",
              )}
            >
              <div className={popoverListHeader}>
                {/* Keys stay in the field: typing would otherwise move the
                    menu's highlight, and Escape closes the menu. */}
                {searchField({ onKeyDown: (e) => e.stopPropagation() })}
              </div>

              <div className={cn(popoverList, "max-h-80 min-h-0 flex-1")}>
                {visibleSelected.length > 0 && (
                  <div className={popoverListGroup}>
                    <div className={popoverListLabel}>{t("selected_tags")}</div>
                    {visibleSelected.map((tag) => (
                      <DropdownMenuCheckboxItem
                        key={tag.id}
                        className={cn(popoverListItem, "cursor-pointer")}
                        checked
                        closeOnClick={false}
                        onCheckedChange={() => handleSelect(tag)}
                      >
                        {renderTagName(tag)}
                      </DropdownMenuCheckboxItem>
                    ))}
                  </div>
                )}

                {isLoadingRoot ? (
                  listStatus(t("loading"), true)
                ) : !rootTags?.results?.length ? (
                  listStatus(t("no_tags_group"))
                ) : (
                  <>
                    {groupTags.length > 0 && (
                      <div className={popoverListGroup}>
                        <div className={popoverListLabel}>
                          {t("tag_groups")}
                        </div>
                        {groupTags.map((tag) => (
                          <Popover
                            key={tag.id}
                            open={groupPopoverOpen === tag.id}
                            onOpenChange={(open) =>
                              setGroupPopoverOpen(open ? tag.id : null)
                            }
                          >
                            <PopoverTrigger asChild>
                              <Button
                                type="button"
                                variant="ghost"
                                className={cn(
                                  popoverListItem,
                                  "h-auto w-full cursor-pointer justify-between pe-2 text-sm font-normal hover:bg-accent focus-visible:bg-accent data-popup-open:bg-accent",
                                )}
                              >
                                <span
                                  className="min-w-0 truncate"
                                  title={tag.display}
                                >
                                  {tag.display}
                                </span>
                                <span className="flex shrink-0 items-center gap-2">
                                  {groupBadge}
                                  <ChevronRight
                                    aria-hidden="true"
                                    className="text-muted-foreground"
                                  />
                                </span>
                              </Button>
                            </PopoverTrigger>
                            <PopoverContent
                              className="w-64 gap-0 overflow-hidden p-0"
                              side="right"
                              align="start"
                              sideOffset={8}
                            >
                              <div
                                className={cn(
                                  popoverListLabel,
                                  "border-b border-border px-3",
                                )}
                              >
                                {tag.display}
                              </div>
                              <div className={cn(popoverList, "max-h-72")}>
                                {isLoadingChildren
                                  ? listStatus(t("loading"), true)
                                  : childTags?.results?.length
                                    ? childTags.results.map((childTag) => (
                                        <Label
                                          key={childTag.id}
                                          className={cn(
                                            popoverListItem,
                                            "flex cursor-pointer items-center pe-2 text-sm font-normal hover:bg-accent",
                                          )}
                                        >
                                          <Checkbox
                                            checked={isSelected(childTag)}
                                            onCheckedChange={() =>
                                              handleSelect(childTag)
                                            }
                                          />
                                          {renderTagName(childTag, false)}
                                        </Label>
                                      ))
                                    : listStatus(t("no_tags"))}
                              </div>
                            </PopoverContent>
                          </Popover>
                        ))}
                      </div>
                    )}

                    {otherTags.length > 0 && (
                      <div className={popoverListGroup}>
                        <div className={popoverListLabel}>
                          {t("other_tags")}
                        </div>
                        {otherTags.map((tag) => (
                          <DropdownMenuCheckboxItem
                            key={tag.id}
                            className={cn(popoverListItem, "cursor-pointer")}
                            checked={isSelected(tag)}
                            closeOnClick={false}
                            onCheckedChange={() => handleSelect(tag)}
                          >
                            {renderTagName(tag)}
                          </DropdownMenuCheckboxItem>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-t border-border px-3 py-2 text-xs text-muted-foreground">
                <span className="flex items-center gap-1.5">
                  <KbdGroup>
                    <Kbd>
                      <ArrowUp aria-hidden="true" />
                    </Kbd>
                    <Kbd>
                      <ArrowDown aria-hidden="true" />
                    </Kbd>
                  </KbdGroup>
                  {t("navigate")}
                </span>
                <span className="flex items-center gap-1.5">
                  <Kbd>
                    <Space aria-hidden="true" />
                  </Kbd>
                  {t("to_select")}
                </span>
              </div>
            </div>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </>
  );
}
