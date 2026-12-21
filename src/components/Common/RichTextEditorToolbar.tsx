import { Toolbar as ToolbarPrimitive } from "@base-ui/react/toolbar";
import { $createHeadingNode, $createQuoteNode } from "@lexical/rich-text";
import { $setBlocksType } from "@lexical/selection";
import {
  activeEditor$,
  applyFormat$,
  applyListType$,
  currentBlockType$,
  currentFormat$,
  currentListType$,
  editorInTable$,
  IS_BOLD,
  IS_HIGHLIGHT,
  IS_ITALIC,
  IS_UNDERLINE,
  readOnly$,
} from "@mdxeditor/editor";
import { useCellValues, usePublisher } from "@mdxeditor/gurx";
import {
  $createParagraphNode,
  $getSelection,
  $isRangeSelection,
  $isTextNode,
  CAN_REDO_COMMAND,
  CAN_UNDO_COMMAND,
  COMMAND_PRIORITY_CRITICAL,
  REDO_COMMAND,
  UNDO_COMMAND,
  type TextFormatType,
} from "lexical";
import {
  Bold,
  ChevronDown,
  Heading1,
  Heading2,
  Heading3,
  Heading4,
  Heading5,
  Heading6,
  Highlighter,
  Italic,
  List,
  ListChecks,
  ListOrdered,
  Pilcrow,
  Redo2,
  RemoveFormatting,
  TextQuote,
  Type,
  Underline,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { Button, buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Separator } from "@/components/ui/separator";
import { Toggle } from "@/components/ui/toggle";
import { TooltipComponent } from "@/components/ui/tooltip";

import { ReportImagePicker } from "@/components/Common/ReportImagePicker";
import { useIncomingReportImage } from "@/components/Common/useIncomingReportImage";
import { useReportEnhance } from "@/components/Common/useReportEnhance";

/** A paragraph, a quote, or a heading of a level. */
type TextStyle =
  "paragraph" | "quote" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6";

type ListType = "bullet" | "number" | "check";

const TEXT_STYLES: { style: TextStyle; icon: LucideIcon }[] = [
  { style: "paragraph", icon: Pilcrow },
  { style: "quote", icon: TextQuote },
  { style: "h1", icon: Heading1 },
  { style: "h2", icon: Heading2 },
  { style: "h3", icon: Heading3 },
  { style: "h4", icon: Heading4 },
  { style: "h5", icon: Heading5 },
  { style: "h6", icon: Heading6 },
];

const MARKS: {
  format: TextFormatType;
  flag: number;
  label: "bold" | "italic" | "underline" | "highlight";
  icon: LucideIcon;
}[] = [
  { format: "bold", flag: IS_BOLD, label: "bold", icon: Bold },
  { format: "italic", flag: IS_ITALIC, label: "italic", icon: Italic },
  {
    format: "underline",
    flag: IS_UNDERLINE,
    label: "underline",
    icon: Underline,
  },
  {
    format: "highlight",
    flag: IS_HIGHLIGHT,
    label: "highlight",
    icon: Highlighter,
  },
];

const LISTS: {
  type: ListType;
  label: "bulletedList" | "numberedList" | "checkList";
  icon: LucideIcon;
}[] = [
  { type: "bullet", label: "bulletedList", icon: List },
  { type: "number", label: "numberedList", icon: ListOrdered },
  { type: "check", label: "checkList", icon: ListChecks },
];

/** 44px touch targets on a phone. */
const MOBILE_CONTROL = "size-11 min-w-11 p-0";

/** Keeps the editor's selection when a toolbar button is pressed. */
const keepSelection = (event: React.MouseEvent) => event.preventDefault();

interface Choice {
  key: string;
  label: string;
  icon: LucideIcon;
  checked: boolean;
  choose: () => void;
}

export function RichTextEditorToolbar() {
  useIncomingReportImage();
  const { t } = useTranslation();
  const [
    activeEditor,
    currentFormat,
    currentListType,
    currentBlockType,
    inTable,
    readOnly,
  ] = useCellValues(
    activeEditor$,
    currentFormat$,
    currentListType$,
    currentBlockType$,
    editorInTable$,
    readOnly$,
  );
  const enhance = useReportEnhance(readOnly);
  const applyFormat = usePublisher(applyFormat$);
  const applyListType = usePublisher(applyListType$);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  // A choice picked in a menu returns focus to the note, not to the trigger.
  const choiceMade = useRef(false);

  useEffect(() => {
    if (!activeEditor) return;
    const unregisterUndo = activeEditor.registerCommand(
      CAN_UNDO_COMMAND,
      (available) => {
        setCanUndo(available);
        return false;
      },
      COMMAND_PRIORITY_CRITICAL,
    );
    const unregisterRedo = activeEditor.registerCommand(
      CAN_REDO_COMMAND,
      (available) => {
        setCanRedo(available);
        return false;
      },
      COMMAND_PRIORITY_CRITICAL,
    );
    return () => {
      unregisterUndo();
      unregisterRedo();
    };
  }, [activeEditor]);

  if (readOnly) return null;

  const label = {
    bold: t("rich_text_editor.toolbar.bold"),
    italic: t("rich_text_editor.toolbar.italic"),
    underline: t("rich_text_editor.toolbar.underline"),
    highlight: t("rich_text_editor.toolbar.highlight"),
    bulletedList: t("rich_text_editor.toolbar.bulletedList"),
    numberedList: t("rich_text_editor.toolbar.numberedList"),
    checkList: t("rich_text_editor.toolbar.checkList"),
  };
  const styleLabel = (style: TextStyle) =>
    style === "paragraph"
      ? t("rich_text_editor.toolbar.blockTypes.paragraph")
      : style === "quote"
        ? t("rich_text_editor.toolbar.blockTypes.quote")
        : t("rich_text_editor.toolbar.blockTypes.heading", {
            level: Number(style.slice(1)),
          });

  const activeList = LISTS.find((list) => list.type === currentListType);
  const textStyle: TextStyle =
    TEXT_STYLES.find((entry) => entry.style === currentBlockType)?.style ??
    "paragraph";
  const TextStyleIcon =
    TEXT_STYLES.find((entry) => entry.style === textStyle)?.icon ?? Pilcrow;
  const activeMarks = MARKS.filter((mark) => (currentFormat & mark.flag) !== 0);

  /** Puts the caret back in the note, with the selection it had, at once:
   *  Lexical's own focus() restores it a moment later, and a menu opened in
   *  that moment would lose its focus to the note and close. */
  const refocus = () => {
    if (!activeEditor) return;
    activeEditor.getRootElement()?.focus({ preventScroll: true });
    activeEditor.update(
      () => {
        const selection = $getSelection();
        if (selection) selection.dirty = true;
      },
      { discrete: true },
    );
  };

  const setTextStyle = (style: TextStyle) => {
    if (!activeEditor) return;
    // A style picked in a list takes the line out of the list.
    if (currentListType) applyListType("");
    activeEditor.update(
      () => {
        const selection = $getSelection();
        if (!$isRangeSelection(selection)) return;
        $setBlocksType(selection, () => {
          if (style === "quote") return $createQuoteNode();
          if (style === "paragraph") return $createParagraphNode();
          return $createHeadingNode(style);
        });
      },
      {
        discrete: true,
        // Commit the block and selection together. A delayed editor.focus()
        // can restore an older range after the user has resumed typing.
        onUpdate: refocus,
      },
    );
  };

  const toggleList = (type: ListType) =>
    applyListType(currentListType === type ? "" : type);

  const clearFormatting = () => {
    if (!activeEditor) return;
    if (currentListType) applyListType("");
    activeEditor.update(
      () => {
        const selection = $getSelection();
        if (!$isRangeSelection(selection)) return;
        selection.getNodes().forEach((node) => {
          if ($isTextNode(node)) node.setFormat(0);
        });
        selection.setFormat(0);
        $setBlocksType(selection, () => $createParagraphNode());
      },
      { discrete: true, onUpdate: refocus },
    );
  };

  const separator = <Separator orientation="vertical" className="mx-1" />;

  const toggle = (
    key: string,
    text: string,
    Icon: LucideIcon,
    pressed: boolean,
    onPress: () => void,
    disabled = false,
  ) => (
    <TooltipComponent key={key} content={text}>
      <ToolbarPrimitive.Button
        render={
          <Toggle size="sm" pressed={pressed} onPressedChange={onPress} />
        }
        aria-label={text}
        disabled={disabled}
        focusableWhenDisabled={false}
        onMouseDown={keepSelection}
      >
        <Icon className="size-4" aria-hidden="true" />
      </ToolbarPrimitive.Button>
    </TooltipComponent>
  );

  const iconButton = (
    text: string,
    Icon: LucideIcon,
    onClick: () => void,
    options: { disabled?: boolean; mobile?: boolean } = {},
  ) => (
    <TooltipComponent content={text}>
      <ToolbarPrimitive.Button
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className={options.mobile ? MOBILE_CONTROL : "size-8 min-w-8"}
          />
        }
        aria-label={text}
        disabled={options.disabled}
        focusableWhenDisabled={false}
        onMouseDown={keepSelection}
        onClick={onClick}
      >
        <Icon
          className={options.mobile ? "size-5" : "size-4"}
          aria-hidden="true"
        />
      </ToolbarPrimitive.Button>
    </TooltipComponent>
  );

  /** A toolbar menu; its glyph shows what is on at the caret. */
  const choiceMenu = ({
    text,
    icon: Icon,
    active = false,
    mobile,
    groups,
  }: {
    text: string;
    icon: LucideIcon;
    active?: boolean;
    mobile: boolean;
    groups: Choice[][];
  }) => (
    <DropdownMenu
      onOpenChange={(open) => {
        if (open) choiceMade.current = false;
      }}
    >
      <ToolbarPrimitive.Button
        render={
          <DropdownMenuTrigger
            className={cn(
              buttonVariants({ variant: "ghost", size: "sm" }),
              "gap-0.5 px-2",
              mobile && "h-11 w-11 min-w-11 px-0 @xs:w-14",
              active && "bg-muted text-foreground",
            )}
          />
        }
        aria-label={text}
      >
        <Icon className={mobile ? "size-5" : "size-4"} aria-hidden="true" />
        <ChevronDown
          className={cn(
            "size-3.5 text-muted-foreground",
            mobile && "size-3 @xs:size-3.5",
          )}
          aria-hidden="true"
        />
      </ToolbarPrimitive.Button>
      <DropdownMenuContent
        align="start"
        className="min-w-44"
        finalFocus={() => {
          if (!choiceMade.current || !activeEditor) return true;
          refocus();
          return false;
        }}
      >
        {groups.map((choices, index) => (
          <div key={choices[0]?.key ?? index} className="contents">
            {index > 0 && <DropdownMenuSeparator />}
            {choices.map((choice) => (
              <DropdownMenuCheckboxItem
                key={choice.key}
                checked={choice.checked}
                onCheckedChange={() => {
                  choiceMade.current = true;
                  choice.choose();
                }}
              >
                <choice.icon
                  className="text-muted-foreground"
                  aria-hidden="true"
                />
                {choice.label}
              </DropdownMenuCheckboxItem>
            ))}
          </div>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const styleChoices: Choice[] = TEXT_STYLES.map(({ style, icon }) => ({
    key: style,
    label: styleLabel(style),
    icon,
    checked: !activeList && style === textStyle,
    choose: () => setTextStyle(style),
  }));
  const listChoices: Choice[] = LISTS.map((list) => ({
    key: list.type,
    label: label[list.label],
    icon: list.icon,
    checked: currentListType === list.type,
    choose: () => toggleList(list.type),
  }));
  const markChoices: Choice[] = MARKS.map((mark) => ({
    key: mark.format,
    label: label[mark.label],
    icon: mark.icon,
    checked: (currentFormat & mark.flag) !== 0,
    choose: () => applyFormat(mark.format),
  }));

  const currentStyleLabel = styleLabel(textStyle);
  const blockLabel = activeList ? label[activeList.label] : currentStyleLabel;
  const textStyleText = t("rich_text_text_style");
  const undo = () => activeEditor?.dispatchCommand(UNDO_COMMAND, undefined);
  const redo = () => activeEditor?.dispatchCommand(REDO_COMMAND, undefined);
  const toolbarLabel = t("rich_text_editor.toolbar.toggleGroup");

  return (
    <>
      {/* From md: one row that wraps; nothing hides in a menu. */}
      <ToolbarPrimitive.Root
        aria-label={toolbarLabel}
        className="hidden flex-wrap items-center gap-1 rounded-t-lg border-b border-border bg-soft-background px-2 py-1.5 md:flex"
      >
        {iconButton(t("undo"), Undo2, undo, { disabled: !canUndo })}
        {iconButton(t("redo"), Redo2, redo, { disabled: !canRedo })}
        {separator}
        {choiceMenu({
          text: `${textStyleText}, ${currentStyleLabel}`,
          icon: TextStyleIcon,
          mobile: false,
          groups: [
            styleChoices.map((choice) => ({
              ...choice,
              checked: choice.key === textStyle,
            })),
          ],
        })}
        {separator}
        {MARKS.map((mark) =>
          toggle(
            mark.format,
            label[mark.label],
            mark.icon,
            (currentFormat & mark.flag) !== 0,
            () => applyFormat(mark.format),
          ),
        )}
        {separator}
        {LISTS.map((list) =>
          toggle(
            list.type,
            label[list.label],
            list.icon,
            currentListType === list.type,
            () => toggleList(list.type),
            inTable,
          ),
        )}
        <ReportImagePicker />
        {enhance.button}
        <span className="flex-1" />
        <ToolbarPrimitive.Button
          render={<Button type="button" variant="ghost" size="sm" />}
          onMouseDown={keepSelection}
          onClick={clearFormatting}
        >
          <RemoveFormatting data-icon="inline-start" aria-hidden="true" />
          {t("clear")}
        </ToolbarPrimitive.Button>
      </ToolbarPrimitive.Root>

      {/* Below md: keep the controls in one 44px-high row. Text style with list type, and
          formatting, are menus whose glyph shows what is on at the caret. The
          spacing follows the editor's own width, which differs in a side panel. */}
      <div className="@container md:hidden">
        <ToolbarPrimitive.Root
          aria-label={toolbarLabel}
          className="flex items-center gap-px overflow-x-auto rounded-t-lg border-b border-border bg-soft-background px-px py-1.5 @xs:gap-0.5 @xs:px-1.5"
        >
          {choiceMenu({
            text: `${textStyleText}, ${blockLabel}`,
            icon: activeList?.icon ?? TextStyleIcon,
            mobile: true,
            groups: inTable ? [styleChoices] : [styleChoices, listChoices],
          })}
          {choiceMenu({
            text: t("rich_text_formatting"),
            icon: activeMarks.length === 1 ? activeMarks[0].icon : Type,
            active: activeMarks.length > 0,
            mobile: true,
            groups: [markChoices],
          })}
          {iconButton(t("undo"), Undo2, undo, {
            disabled: !canUndo,
            mobile: true,
          })}
          {iconButton(t("redo"), Redo2, redo, {
            disabled: !canRedo,
            mobile: true,
          })}
          <ReportImagePicker compact />
          {enhance.button}
          {iconButton(
            t("rich_text_clear_formatting"),
            RemoveFormatting,
            clearFormatting,
            {
              mobile: true,
            },
          )}
        </ToolbarPrimitive.Root>
      </div>
      {enhance.message}
    </>
  );
}
