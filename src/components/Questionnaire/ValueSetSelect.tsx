import { ChevronsUpDown as CaretSortIcon } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";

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
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

import { ValueSetPickerSearch } from "@/components/Questionnaire/ValueSetPickerSearch";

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
      title={title}
      starShortcut={starShortcut}
      addedCodes={addedCodes}
      enterHintKey={enterHintKey}
      compactList={compactList}
      footerAction={footerAction}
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
