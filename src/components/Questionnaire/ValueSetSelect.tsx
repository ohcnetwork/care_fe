import { ChevronsUpDown as CaretSortIcon } from "lucide-react";
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerContent,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import {
  fieldTriggerLayout,
  fieldTriggerSurface,
  invalidTriggerRing,
  triggerFocus,
} from "@/components/ui/field-trigger-styles";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

import { ValueSetPickerSearch } from "@/components/Questionnaire/ValueSetPickerSearch";
import ValueSetSearchContent from "@/components/Questionnaire/ValueSetSearchContent";

import useBreakpoints from "@/hooks/useBreakpoints";

import { Code } from "@/types/base/code/code";
import { useTranslation } from "react-i18next";

type ButtonProps = Omit<React.ComponentProps<typeof Button>, keyof Props>;

interface Props {
  system: string;
  /** Pins the lookup to one exact valueset, bypassing slug resolution. */
  valuesetId?: string;
  value?: Code | null;
  onSelect: (value: Code) => void;
  placeholder?: string;
  count?: number;
  searchPostFix?: string;
  hideTrigger?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  showCode?: boolean;
  title?: string;
  closeOnSelect?: boolean;
  mobileTrigger?: React.ReactNode;
  /** Replaces the default trigger in the popover and, unless
   *  `mobileTrigger` is given, in the drawer. */
  trigger?: React.ReactNode;
  /** Mobile only: rendered inside the drawer content, so a drawer it holds nests on top. */
  drawerChildren?: React.ReactNode;
  /** Always render the drawer, even at widths where this would be a popover. */
  drawerOnly?: boolean;
  /** Desktop popover only. Pass false so a click outside closes it and still
   *  reaches its target, e.g. the next field in a table row. */
  modal?: boolean;
  /** Ctrl+D (⌘D) stars the highlighted option, with a footer hint, where the
   *  user can star. On by default; pass false where the key means something
   *  else. */
  starShortcut?: boolean;
  /** Rendered below the search in the popover and the drawer alike. */
  footer?: React.ReactNode;
  /** See `ValueSetSearchContent`. */
  addedCodes?: ReadonlySet<string>;
  /** See `ValueSetSearchContent`. */
  enterHintKey?: string;
  /** See `ValueSetSearchContent`. */
  compactList?: boolean;
  /** See `ValueSetSearchContent`. */
  footerAction?: React.ReactNode;
  /** Desktop only: the search input sits in the page in place of a trigger,
   *  framed by this (an icon, a border), and the popover holds only the
   *  list. Typing, a click or ↓ opens the list; leaving the field closes it.
   *  The drawer keeps its trigger. */
  searchField?: (input: React.ReactNode) => React.ReactNode;
  /** Offer what the user typed as an option, for terms not in the valueset. */
  allowOther?: boolean;
  /** The text the search starts with each time the picker opens. */
  initialSearch?: string;
}

export default function ValueSetSelect({
  system,
  valuesetId,
  value,
  onSelect,
  placeholder = "Search...",
  count = 10,
  searchPostFix = "",
  hideTrigger = false,
  open: controlledOpen,
  onOpenChange: onControlledOpenChange,
  closeOnSelect = true,
  showCode = false,
  title,
  mobileTrigger,
  trigger,
  drawerChildren,
  drawerOnly = false,
  modal = true,
  starShortcut = true,
  footer,
  addedCodes,
  enterHintKey,
  compactList,
  footerAction,
  searchField,
  allowOther = false,
  initialSearch,
  ...props
}: Props & ButtonProps) {
  const { t } = useTranslation();
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = controlledOpen ?? uncontrolledOpen;
  const setOpen = onControlledOpenChange ?? setUncontrolledOpen;
  const isMobile = useBreakpoints({ default: true, sm: false }) || drawerOnly;
  const inputRef = useRef<HTMLInputElement>(null);
  // Each opening starts a fresh search. Counting openings, rather than keying
  // on `open`, keeps a closing picker from remounting its search: the new
  // search would autofocus and pull focus from a picker opened meanwhile,
  // closing both.
  const [session, setSession] = useState(0);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setSession(session + 1);
  }

  useEffect(() => {
    if (open && isMobile) {
      const timer = setTimeout(() => {
        inputRef.current?.focus();
      }, 200);
      return () => clearTimeout(timer);
    }
  }, [open, isMobile]);
  // A field like the Selects and inputs beside it; a caller that asks for a
  // button variant or size gets that button.
  const { variant, size, className, ...triggerProps } = props;
  const defaultTrigger = (wrap: boolean) => {
    const label = (
      <>
        <span className={cn(!wrap && "truncate")}>
          {value?.display || placeholder}
          {value?.display && showCode && (
            <span className="text-xs ml-1">({value?.code})</span>
          )}
        </span>
        <CaretSortIcon className="size-4 shrink-0 opacity-50" />
      </>
    );
    const layout = cn(
      "justify-between font-normal",
      wrap ? "w-full whitespace-normal text-left" : "truncate",
      !value?.display && "text-placeholder-foreground",
    );
    if (variant || size) {
      return (
        <Button
          type="button"
          variant={variant ?? "white"}
          size={size}
          role="combobox"
          className={cn(layout, "border-gray-300 shadow-xs", className)}
          {...triggerProps}
        >
          {label}
        </Button>
      );
    }
    return (
      <button
        type="button"
        role="combobox"
        className={cn(
          fieldTriggerLayout,
          fieldTriggerSurface,
          triggerFocus,
          invalidTriggerRing,
          layout,
          className as string | undefined,
        )}
        {...(triggerProps as React.ComponentProps<"button">)}
      >
        {label}
      </button>
    );
  };

  const searchContent = (
    <ValueSetPickerSearch
      key={session}
      inputRef={inputRef}
      system={system}
      valuesetId={valuesetId}
      onSelect={(selected) => {
        onSelect(selected);
        if (closeOnSelect) {
          setOpen(false);
        } else if (!isMobile) {
          inputRef.current?.focus();
        }
      }}
      placeholder={placeholder}
      count={count}
      searchPostFix={searchPostFix}
      showCode={showCode}
      selected={value}
      title={title}
      // In the drawer only: the popover closes by clicking outside.
      onClose={isMobile && !hideTrigger ? () => setOpen(false) : undefined}
      starShortcut={starShortcut}
      addedCodes={addedCodes}
      enterHintKey={enterHintKey}
      compactList={compactList}
      footerAction={footerAction}
      allowOther={allowOther}
      initialSearch={initialSearch}
    />
  );

  if (isMobile && !hideTrigger) {
    return (
      <Drawer open={open} onOpenChange={setOpen}>
        <DrawerTrigger asChild>
          {mobileTrigger ?? trigger ?? defaultTrigger(true)}
        </DrawerTrigger>

        <DrawerContent height="fixed">
          <DrawerTitle className="sr-only">
            {title || t("select_value")}
          </DrawerTitle>
          {searchContent}
          {footer}
          {drawerChildren}
        </DrawerContent>
      </Drawer>
    );
  }

  if (hideTrigger) {
    return searchContent;
  }

  if (searchField) {
    return (
      <InlineSearch
        {...{
          system,
          valuesetId,
          onSelect,
          placeholder,
          count,
          searchPostFix,
          showCode,
          closeOnSelect,
          starShortcut,
          footer,
          addedCodes,
          enterHintKey,
          compactList,
          footerAction,
          open,
          setOpen,
          searchField,
          allowOther,
          disabled: props.disabled ?? undefined,
        }}
      />
    );
  }

  return (
    <>
      <Popover open={open} onOpenChange={setOpen} modal={modal}>
        <PopoverTrigger asChild>
          {trigger ?? defaultTrigger(false)}
        </PopoverTrigger>
        <PopoverContent
          // One column of options: as wide as the field, within limits, and
          // no taller than the space left on screen.
          className="max-h-(--available-height) w-(--anchor-width) max-w-2xl min-w-96 overflow-clip p-0 transition-all"
          align="start"
        >
          {searchContent}
          {footer}
        </PopoverContent>
      </Popover>
    </>
  );
}

/** The desktop `searchField` picker: one input in the page is both the field
 *  and the search, with the list in a popover anchored under it. */
function InlineSearch({
  open,
  setOpen,
  searchField,
  onSelect,
  closeOnSelect,
  footer,
  disabled,
  ...searchProps
}: Pick<
  Props,
  | "system"
  | "valuesetId"
  | "onSelect"
  | "placeholder"
  | "count"
  | "searchPostFix"
  | "showCode"
  | "closeOnSelect"
  | "starShortcut"
  | "footer"
  | "addedCodes"
  | "enterHintKey"
  | "compactList"
  | "footerAction"
  | "allowOther"
> & {
  open: boolean;
  setOpen: (open: boolean) => void;
  searchField: (input: React.ReactNode) => React.ReactNode;
  disabled?: boolean;
}) {
  const [search, setSearch] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const fieldRef = useRef<HTMLDivElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);

  // A closed list starts afresh next time.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (!open) setSearch("");
  }

  // Opened from outside (an empty form opens it), the field takes focus so
  // typing searches.
  useEffect(() => {
    if (open && document.activeElement !== inputRef.current) {
      inputRef.current?.focus({ preventScroll: true });
    }
  }, [open]);

  // cmdk always marks its input expanded; say whether the list is showing.
  useLayoutEffect(() => {
    inputRef.current?.setAttribute("aria-expanded", String(open));
  }, [open]);

  const within = (target: EventTarget | null) =>
    target instanceof Node &&
    (!!fieldRef.current?.contains(target) ||
      !!popupRef.current?.contains(target));

  return (
    <Popover open={open} onOpenChange={setOpen} modal={false}>
      <ValueSetSearchContent
        {...searchProps}
        search={search}
        onSearchChange={(value) => {
          setSearch(value);
          if (!open) setOpen(true);
        }}
        inputRef={inputRef}
        active={open}
        onSelect={(selected) => {
          onSelect(selected);
          setSearch("");
          if (closeOnSelect ?? true) setOpen(false);
        }}
        split={{
          inputProps: {
            disabled,
            onClick: () => setOpen(true),
            onKeyDown: (event) => {
              if (!open && event.key === "ArrowDown") {
                event.preventDefault();
                setOpen(true);
              }
            },
            // Tabbing away closes the list; a press in the list keeps focus
            // here (see the popup's onMouseDown), so it doesn't.
            onBlur: (event) => {
              if (!within(event.relatedTarget)) setOpen(false);
            },
          },
          renderInput: (input) => (
            <PopoverAnchor ref={fieldRef}>{searchField(input)}</PopoverAnchor>
          ),
          renderBody: (body) => (
            <PopoverContent
              ref={popupRef}
              className="max-h-(--available-height) w-(--anchor-width) max-w-2xl min-w-96 gap-0 overflow-clip p-0 transition-all"
              align="start"
              // Focus stays in the field, where typing searches.
              initialFocus={false}
              finalFocus={false}
              // A press in the field itself isn't outside.
              onInteractOutside={(event) => {
                const original = event.detail.originalEvent;
                if (
                  within(original.target) ||
                  (original instanceof FocusEvent &&
                    within(original.relatedTarget))
                ) {
                  event.preventDefault();
                }
              }}
              onMouseDown={(event) => {
                // Keep focus in the field, but let the list's own controls
                // (the star, the variant chooser) take a click.
                if (!(event.target as HTMLElement).closest("button")) {
                  event.preventDefault();
                }
              }}
            >
              {body}
              {footer}
            </PopoverContent>
          ),
        }}
      />
    </Popover>
  );
}
