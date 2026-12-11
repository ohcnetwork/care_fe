import { ChevronDown, X } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { ButtonGroup } from "@/components/ui/button-group";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
} from "@/components/ui/combobox";
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import {
  fieldTriggerLayout,
  fieldTriggerSurface,
  invalidTriggerRing,
  triggerFocus,
} from "@/components/ui/field-trigger-styles";

import { CardListSkeleton } from "@/components/Common/SkeletonLoading";

import useBreakpoints from "@/hooks/useBreakpoints";
import { ShortcutBadge } from "@/Utils/keyboardShortcutComponents";

interface AutoCompleteOption {
  label: string;
  value: string;
}

interface AutocompleteProps {
  options: AutoCompleteOption[];
  isLoading?: boolean;
  value: string;
  onChange: (value: string) => void;
  onSearch?: (value: string) => void;
  onOpenChange?: (open: boolean) => void;
  placeholder?: string;
  inputPlaceholder?: string;
  noOptionsMessage?: React.ReactNode;
  disabled?: boolean;
  align?: "start" | "center" | "end";
  className?: string;
  popoverClassName?: string;
  popoverContentClassName?: string;
  freeInput?: boolean;
  closeOnSelect?: boolean;
  showClearButton?: boolean;
  ref?: React.RefCallback<HTMLButtonElement | null>;
  "aria-invalid"?: boolean;
  id?: string;
  "aria-labelledby"?: string;
  shortcutId?: string;
  /** What the field shows for the picked option, when shorter than its
   *  label; the full label stays in the list and the field's tooltip. */
  selectedLabel?: (option: AutoCompleteOption) => string;
  /** While searching, highlight the first match, so Enter picks it. */
  autoHighlight?: boolean;
  /**
   * A character typed on the closed field opens the list and starts its
   * search with it. Without it, the list's own type-ahead picks the first
   * option that starts with the letter, unseen, while the list stays shut.
   */
  typeToSearch?: boolean;
  /** For the list's rows, as their size. */
  itemClassName?: string;
}

export default function Autocomplete({
  options,
  isLoading = false,
  value,
  onChange,
  onSearch,
  onOpenChange,
  placeholder,
  inputPlaceholder,
  noOptionsMessage,
  disabled,
  align = "start",
  className,
  popoverClassName,
  popoverContentClassName,
  freeInput = false,
  closeOnSelect = true,
  showClearButton = true,
  ref,
  shortcutId,
  selectedLabel,
  autoHighlight = false,
  typeToSearch = false,
  itemClassName,
  ...props
}: AutocompleteProps) {
  const { t } = useTranslation();
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const controlRef = React.useRef<HTMLDivElement>(null);
  const searchRef = React.useRef<HTMLInputElement>(null);
  const isMobile = useBreakpoints({ default: true, sm: false });
  const selectedOption = options.find((option) => option.value === value);
  const displayText = selectedOption?.label || (freeInput ? value : "");
  const shownText =
    selectedOption && selectedLabel
      ? selectedLabel(selectedOption)
      : displayText;
  const clearVisible = !!selectedOption && showClearButton && !disabled;

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) setQuery("");
    onOpenChange?.(nextOpen);
  };

  /** Search for what was typed, as typing in the open list's field does. */
  const search = (text: string) => {
    setQuery(text);
    if (freeInput) {
      const match = options.find(
        (option) => option.label.toLowerCase() === text.toLowerCase(),
      );
      onChange(match?.value ?? text);
    } else {
      onSearch?.(text);
    }
  };

  // Keys typed on the trigger before the search box has focus, in order.
  const pendingRef = React.useRef<string | null>(null);
  /**
   * Types into the list's search box once it has opened, as a keystroke
   * there would: the list then searches, and highlights the first match.
   * Types the keys pressed meanwhile too.
   */
  const typeIntoSearch = (tries = 10) =>
    requestAnimationFrame(() => {
      const input = searchRef.current;
      if (!input) {
        if (tries > 0) typeIntoSearch(tries - 1);
        else pendingRef.current = null;
        return;
      }
      const text = pendingRef.current ?? "";
      pendingRef.current = null;
      input.focus();
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set?.call(input, text);
      // Typed input (an inputType) so the list highlights its first match.
      input.dispatchEvent(
        new InputEvent("input", {
          bubbles: true,
          inputType: "insertText",
          data: text,
        }),
      );
    });

  const triggerButton = (
    <button
      {...props}
      ref={ref}
      type="button"
      role="combobox"
      aria-expanded={open}
      disabled={disabled}
      title={displayText || undefined}
      data-shortcut-id={shortcutId}
      className={cn(
        fieldTriggerLayout,
        fieldTriggerSurface,
        triggerFocus,
        invalidTriggerRing,
        "min-w-0 flex-1 justify-between font-normal",
        className,
        popoverClassName,
      )}
    >
      <span
        className={cn(
          "w-0 min-w-0 flex-1 truncate text-left",
          !displayText && "text-placeholder-foreground",
        )}
      >
        {shownText || placeholder || t("autocomplete_select_placeholder")}
      </span>
      <span className="flex items-center gap-1 shrink-0">
        {shortcutId && <ShortcutBadge actionId={shortcutId} />}
        {!clearVisible && (
          <ChevronDown className="size-4 text-muted-foreground" />
        )}
      </span>
    </button>
  );

  const clearButton = clearVisible && (
    <button
      type="button"
      data-slot="autocomplete-clear"
      aria-label={t("clear")}
      className={cn(
        fieldTriggerSurface,
        triggerFocus,
        "inline-flex size-12 shrink-0 items-center justify-center md:size-10",
      )}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onChange("");
        onSearch?.("");
        handleOpenChange(false);
      }}
    >
      <X aria-hidden="true" className="size-4" />
    </button>
  );

  const content = (
    <>
      <div className="p-2 border-b border-gray-100 shadow-xs">
        <ComboboxInput
          ref={searchRef}
          placeholder={inputPlaceholder || t("autocomplete_search_placeholder")}
          aria-label={inputPlaceholder || t("autocomplete_search_placeholder")}
          disabled={disabled}
          showTrigger={false}
        />
      </div>
      {isLoading ? (
        <CardListSkeleton count={3} />
      ) : (
        <ComboboxEmpty>
          {noOptionsMessage || t("autocomplete_no_options")}
        </ComboboxEmpty>
      )}
      <ComboboxList showScrollbar className="flex-1 min-h-0">
        {(option: AutoCompleteOption) => (
          <ComboboxItem
            key={option.value}
            value={option}
            className={cn(isMobile && "min-h-11 py-2.5", itemClassName)}
          >
            {option.label}
          </ComboboxItem>
        )}
      </ComboboxList>
    </>
  );

  return (
    <Combobox<AutoCompleteOption>
      items={isLoading ? [] : options}
      value={selectedOption ?? null}
      inputValue={query}
      open={open}
      inline={isMobile}
      disabled={disabled}
      filter={onSearch ? null : undefined}
      autoHighlight={autoHighlight && !!query}
      isItemEqualToValue={(option, selected) => option.value === selected.value}
      onInputValueChange={(nextQuery, details) => {
        setQuery(nextQuery);
        if (
          details.reason !== "input-change" &&
          details.reason !== "input-clear"
        )
          return;
        search(nextQuery);
      }}
      onValueChange={(option) => {
        if (option) onChange(option.value);
      }}
      onOpenChange={(nextOpen, details) => {
        if (!nextOpen && details.reason === "item-press" && !closeOnSelect) {
          details.cancel();
          return;
        }
        handleOpenChange(nextOpen);
      }}
    >
      {isMobile ? (
        <Drawer open={open} onOpenChange={handleOpenChange}>
          <ButtonGroup className="w-full min-w-0">
            <DrawerTrigger asChild>{triggerButton}</DrawerTrigger>
            {clearButton}
          </ButtonGroup>
          <DrawerContent
            aria-describedby={undefined}
            height="fixed"
            className="p-1.5"
          >
            <DrawerHeader className="pl-1 md:pb-2" showCloseButton>
              <DrawerTitle>{placeholder || t("search")}</DrawerTitle>
            </DrawerHeader>
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]">
              {content}
            </div>
          </DrawerContent>
        </Drawer>
      ) : (
        <>
          <ButtonGroup ref={controlRef} className="w-full min-w-0">
            <ComboboxTrigger
              render={triggerButton}
              showChevron={false}
              onKeyDown={(event) => {
                const pending = pendingRef.current !== null;
                if (
                  !typeToSearch ||
                  (open && !pending) ||
                  event.key.length !== 1 ||
                  event.key === " " ||
                  event.ctrlKey ||
                  event.metaKey ||
                  event.altKey
                ) {
                  return;
                }
                event.preventDefault();
                event.preventBaseUIHandler();
                // A key typed while the list opens joins the first ones.
                pendingRef.current = (pendingRef.current ?? "") + event.key;
                if (pending) return;
                handleOpenChange(true);
                typeIntoSearch();
              }}
            />
            {clearButton}
          </ButtonGroup>
          {/* Anchored to the whole control (trigger + clear) and start-aligned; narrow
              triggers get the standard popover width so options don't wrap.
              `data-chips={false}`: a custom anchor here is not a chips input. */}
          <ComboboxContent
            anchor={controlRef}
            data-chips={false}
            align={align}
            className={cn(
              "flex w-(--anchor-width) min-w-[max(var(--anchor-width),--spacing(72))] min-h-40 flex-col",
              popoverContentClassName,
            )}
          >
            {content}
          </ComboboxContent>
        </>
      )}
    </Combobox>
  );
}
