// CareUI registry source: ohcnetwork/careui (unreleased; after 70c003f).
// care_fe: the default labels come from i18next.
/**
 * @name rich-text-editor
 * @description A rich-text editor with text styles, inline formatting, lists and checklists. Takes and gives HTML or markdown.
 * @dependencies @tiptap/react @tiptap/pm @tiptap/starter-kit @tiptap/extension-underline @tiptap/extension-highlight @tiptap/extension-task-list @tiptap/extension-task-item @tiptap/extension-character-count @tiptap/markdown lucide-react
 * @registryDependencies button native-select separator toggle tooltip
 * @type registry:ui
 */
"use client";

import { CharacterCount } from "@tiptap/extension-character-count";
import Highlight from "@tiptap/extension-highlight";
import { TaskItem } from "@tiptap/extension-task-item";
import { TaskList } from "@tiptap/extension-task-list";
import Underline from "@tiptap/extension-underline";
import { Markdown } from "@tiptap/markdown";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { TextSelection } from "@tiptap/pm/state";
import {
  EditorContent,
  Extension,
  NodeViewContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  useEditor,
  useEditorState,
  type Editor,
  type JSONContent,
  type ReactNodeViewProps,
} from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import {
  Bold,
  Check,
  ChevronDown,
  Highlighter,
  Italic,
  List,
  ListChecks,
  ListOrdered,
  Redo2,
  RemoveFormatting,
  Underline as UnderlineIcon,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { Separator } from "@/components/ui/separator";
import { Toggle } from "@/components/ui/toggle";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

// ─── Types ──────────────────────────────────────────────────────────────────

type RichTextFormat = "html" | "markdown";

type ListType = "bulletList" | "orderedList" | "taskList";

type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;

/** A paragraph, a quote, or a heading of a level: "h1" to "h6". */
type TextStyle = "paragraph" | "quote" | `h${HeadingLevel}`;

const HEADING_LEVELS: HeadingLevel[] = [1, 2, 3, 4, 5, 6];

/** `responsive` switches at the md breakpoint; the others fix one layout. */
type RichTextEditorLayout = "responsive" | "desktop" | "mobile";

/** Classes for each layout: shown on a large screen, on a small one. */
const LAYOUT = {
  responsive: {
    large: "hidden md:flex",
    small: "flex md:hidden",
    minHeight: "min-h-24",
    inset: "px-4 md:px-5",
    placeholder: "left-4 md:left-5",
  },
  desktop: {
    large: "flex",
    small: "hidden",
    minHeight: "min-h-24",
    inset: "px-5",
    placeholder: "left-5",
  },
  mobile: {
    large: "hidden",
    small: "flex",
    minHeight: "min-h-24",
    inset: "px-4",
    placeholder: "left-4",
  },
} as const;

/** Every word the editor shows or announces, for translation. */
interface RichTextEditorLabels {
  toolbar: string;
  undo: string;
  redo: string;
  textStyle: string;
  paragraph: string;
  quote: string;
  heading: (level: number) => string;
  bold: string;
  italic: string;
  underline: string;
  highlight: string;
  bulletedList: string;
  numberedList: string;
  checklist: string;
  clear: string;
  clearFormatting: string;
  hideKeyboard: string;
  /** The checkbox of a checklist item. */
  done: string;
  wordCount: (count: number) => string;
}

const DEFAULT_LABELS: RichTextEditorLabels = {
  toolbar: "Text formatting",
  undo: "Undo",
  redo: "Redo",
  textStyle: "Text style",
  paragraph: "Paragraph",
  quote: "Quote",
  heading: (level) => `Heading ${level}`,
  bold: "Bold",
  italic: "Italic",
  underline: "Underline",
  highlight: "Highlight",
  bulletedList: "Bulleted list",
  numberedList: "Numbered list",
  checklist: "Checklist",
  clear: "Clear",
  clearFormatting: "Clear formatting",
  hideKeyboard: "Hide keyboard",
  done: "Done",
  wordCount: (count) => `${count} ${count === 1 ? "word" : "words"}`,
};

interface RichTextEditorHandle {
  /** The Tiptap editor, once it is created. */
  editor: Editor | null;
  focus: () => void;
  getHTML: () => string;
  getJSON: () => JSONContent | undefined;
  getMarkdown: () => string;
}

type RichTextEditorProps = Omit<
  React.ComponentProps<"div">,
  "onChange" | "defaultValue" | "children" | "ref"
> & {
  /** The content, as HTML or (with `format="markdown"`) markdown. */
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  /** What `value` and `onChange` carry. */
  format?: RichTextFormat;
  placeholder?: string;
  disabled?: boolean;
  "aria-invalid"?: boolean | "true" | "false";
  /** The visible label of the field; labels the editor and shows the word count beside it on small screens. */
  label?: React.ReactNode;
  /** Height the content starts at, e.g. `160` or `"10rem"`; it grows with
   *  the text from there. Defaults to about three lines. */
  minHeight?: number | string;
  /** Height the content grows to before it scrolls. Defaults to 320px. */
  maxHeight?: number | string;
  /** Which toolbar and spacing to use. Defaults to switching at md. */
  layout?: RichTextEditorLayout;
  /** The words the editor uses, to translate them. Defaults to English. */
  labels?: Partial<RichTextEditorLabels>;
  ref?: React.Ref<RichTextEditorHandle>;
  /** The editor's parts. Defaults to the toolbar, the content and the footer. */
  children?: React.ReactNode;
};

interface RichTextEditorContextValue {
  editor: Editor | null;
  disabled: boolean;
  placeholder?: string;
  minHeight?: number | string;
  maxHeight?: number | string;
  layout: RichTextEditorLayout;
  labels: RichTextEditorLabels;
}

const RichTextEditorContext =
  React.createContext<RichTextEditorContextValue | null>(null);

function useRichTextEditor() {
  const context = React.useContext(RichTextEditorContext);
  if (!context) {
    throw new Error("RichTextEditor parts must be used inside RichTextEditor.");
  }
  return context;
}

// ─── Extensions ─────────────────────────────────────────────────────────────

const LIST_TYPES: ListType[] = ["bulletList", "orderedList", "taskList"];

/** Ctrl+Enter (⌘↩ on macOS) ticks or unticks the checklist item at the caret. */
const ChecklistShortcut = Extension.create({
  name: "checklistShortcut",
  addKeyboardShortcuts() {
    return {
      "Mod-Enter": () => {
        const { state, view } = this.editor;
        const { $from } = state.selection;
        for (let depth = $from.depth; depth > 0; depth--) {
          const node = $from.node(depth);
          if (node.type.name === "taskItem") {
            view.dispatch(
              state.tr.setNodeMarkup($from.before(depth), undefined, {
                ...node.attrs,
                checked: !node.attrs.checked,
              }),
            );
            return true;
          }
        }
        return false;
      },
    };
  },
});

function ChecklistItem({ node, updateAttributes, editor }: ReactNodeViewProps) {
  const labels =
    React.useContext(RichTextEditorContext)?.labels ?? DEFAULT_LABELS;
  const checked = Boolean(node.attrs.checked);
  return (
    // The <li> is the node view's own element (see the renderer below).
    <NodeViewWrapper className="flex items-start gap-2">
      {/* A 24px target around the 16px box. */}
      <label
        contentEditable={false}
        className="relative flex size-6 shrink-0 cursor-pointer items-center justify-center"
      >
        <input
          type="checkbox"
          checked={checked}
          disabled={!editor.isEditable}
          aria-label={labels.done}
          onChange={(event) =>
            updateAttributes({ checked: event.target.checked })
          }
          className="peer absolute inset-0 cursor-pointer opacity-0 disabled:cursor-not-allowed"
        />
        <span
          aria-hidden="true"
          className="border-stronger-border bg-background text-primary-foreground peer-checked:border-primary peer-checked:bg-primary peer-focus-visible:ring-ring flex size-4 items-center justify-center rounded-sm border peer-focus-visible:ring-2 peer-focus-visible:ring-offset-2"
        >
          {checked && <Check className="size-3" strokeWidth={3} />}
        </span>
      </label>
      <NodeViewContent
        className={cn(
          "min-w-0 flex-1",
          checked && "text-soft-foreground line-through",
        )}
      />
    </NodeViewWrapper>
  );
}

const ChecklistItemExtension = TaskItem.extend({
  addNodeView() {
    return ReactNodeViewRenderer(ChecklistItem, {
      as: "li",
      attrs: ({ node }) => ({
        "data-type": "taskItem",
        "data-checked": String(Boolean(node.attrs.checked)),
      }),
    });
  },
}).configure({ nested: true });

const contentClassName = cn(
  "flex-1 pt-3 pb-4 text-base leading-6 text-foreground outline-none break-words",
  "[&>*:first-child]:mt-0 [&>*:last-child]:mb-0 [&_p]:my-2",
  "[&_h1]:mt-5 [&_h1]:mb-2 [&_h1]:text-2xl [&_h1]:leading-8 [&_h1]:font-semibold",
  "[&_h2]:mt-4 [&_h2]:mb-2 [&_h2]:text-xl [&_h2]:leading-7 [&_h2]:font-semibold",
  "[&_h3]:mt-4 [&_h3]:mb-2 [&_h3]:text-lg [&_h3]:leading-7 [&_h3]:font-semibold",
  "[&_h4]:mt-3 [&_h4]:mb-2 [&_h4]:text-base [&_h4]:leading-6 [&_h4]:font-semibold [&_h4]:text-muted-foreground",
  "[&_h5]:mt-3 [&_h5]:mb-1 [&_h5]:text-sm [&_h5]:leading-5 [&_h5]:font-semibold",
  "[&_h6]:mt-3 [&_h6]:mb-1 [&_h6]:text-sm [&_h6]:leading-5 [&_h6]:font-semibold [&_h6]:text-muted-foreground",
  "[&_blockquote]:my-2 [&_blockquote]:border-s-2 [&_blockquote]:border-border [&_blockquote]:ps-4 [&_blockquote]:text-muted-foreground",
  "[&_hr]:my-4 [&_hr]:border-border",
  "[&_a]:text-primary [&_a]:underline [&_a]:underline-offset-2",
  "[&_code]:rounded-sm [&_code]:bg-muted [&_code]:px-1 [&_code]:font-mono [&_code]:text-sm",
  "[&_pre]:my-2 [&_pre]:overflow-x-auto [&_pre]:rounded-md [&_pre]:bg-muted [&_pre]:p-3 [&_pre_code]:bg-transparent [&_pre_code]:p-0",
  "[&_ol]:my-2 [&_ol]:list-decimal [&_ol]:ps-6 [&_ul]:my-2 [&_ul]:list-disc [&_ul]:ps-6 [&_li_p]:my-1",
  "[&_ul[data-type=taskList]]:list-none [&_ul[data-type=taskList]]:ps-0",
  "[&_mark]:bg-highlight [&_mark]:text-foreground [&_mark]:rounded-sm [&_mark]:px-0.5",
  "[&_strong]:font-semibold",
);

function textStyleOf(editor: Editor): TextStyle {
  for (const level of HEADING_LEVELS) {
    if (editor.isActive("heading", { level })) return `h${level}`;
  }
  if (editor.isActive("blockquote")) return "quote";
  return "paragraph";
}

/** The innermost list around the caret, and where it starts. */
function listAround(editor: Editor) {
  const { $from } = editor.state.selection;
  for (let depth = $from.depth; depth > 0; depth--) {
    const node = $from.node(depth);
    if (LIST_TYPES.includes(node.type.name as ListType)) {
      return { node, pos: $from.before(depth) };
    }
  }
  return null;
}

/**
 * Turns the list at the caret into `type`, or removes it when it already is
 * one. A list of another type changes in place, every item with it.
 */
function setListType(editor: Editor, type: ListType) {
  const list = listAround(editor);
  if (!list || list.node.type.name === type) {
    const chain = editor.chain().focus();
    if (type === "bulletList") chain.toggleBulletList();
    if (type === "orderedList") chain.toggleOrderedList();
    if (type === "taskList") chain.toggleTaskList();
    chain.run();
    return;
  }
  const { schema, selection } = editor.state;
  const itemType = schema.nodes[type === "taskList" ? "taskItem" : "listItem"];
  const items: ProseMirrorNode[] = [];
  list.node.forEach((item) => {
    items.push(
      itemType.create(
        type === "taskList" ? { checked: false } : null,
        item.content,
        item.marks,
      ),
    );
  });
  const replacement = schema.nodes[type].create(null, items);
  const tr = editor.state.tr.replaceWith(
    list.pos,
    list.pos + list.node.nodeSize,
    replacement,
  );
  // Same structure, same size: the selection keeps its positions.
  tr.setSelection(TextSelection.create(tr.doc, selection.from, selection.to));
  editor.view.dispatch(tr);
  editor.commands.focus();
}

// ─── Root ───────────────────────────────────────────────────────────────────

function readValue(editor: Editor, format: RichTextFormat) {
  if (editor.isEmpty) return "";
  // A block such as a heading at the end keeps an empty paragraph after it
  // to type into; it isn't part of the note.
  return format === "markdown"
    ? editor.getMarkdown().replace(/(\s*&nbsp;)+\s*$/, "")
    : editor.getHTML().replace(/(<p><\/p>)+$/, "");
}

function RichTextEditor({
  value,
  defaultValue,
  onChange,
  format = "html",
  placeholder,
  disabled = false,
  "aria-invalid": ariaInvalid,
  "aria-labelledby": ariaLabelledBy,
  id,
  label,
  minHeight,
  maxHeight,
  layout = "responsive",
  labels: labelOverrides,
  className,
  ref,
  children,
  ...props
}: RichTextEditorProps) {
  const labelId = React.useId();
  const labelledBy = ariaLabelledBy ?? (label ? labelId : undefined);
  const invalid = ariaInvalid === true || ariaInvalid === "true";
  const { t } = useTranslation();
  const translatedLabels = React.useMemo<RichTextEditorLabels>(
    () => ({
      toolbar: t("rich_text_text_formatting"),
      undo: t("undo"),
      redo: t("redo"),
      textStyle: t("rich_text_text_style"),
      paragraph: t("rich_text_paragraph"),
      quote: t("rich_text_quote"),
      heading: (level) => t("rich_text_heading", { level }),
      bold: t("rich_text_bold"),
      italic: t("rich_text_italic"),
      underline: t("rich_text_underline"),
      highlight: t("rich_text_highlight"),
      bulletedList: t("rich_text_bulleted_list"),
      numberedList: t("rich_text_numbered_list"),
      checklist: t("rich_text_checklist"),
      clear: t("clear"),
      clearFormatting: t("rich_text_clear_formatting"),
      hideKeyboard: t("rich_text_hide_keyboard"),
      done: t("done"),
      wordCount: (count) => t("rich_text_word_count", { count }),
    }),
    [t],
  );
  const [initialContent] = React.useState(() => value ?? defaultValue ?? "");
  // The value last sent out or taken in, to tell an outside change from an echo.
  const lastValue = React.useRef(initialContent);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        underline: false,
        // Links stay links; a click puts the caret in them instead of leaving.
        link: { openOnClick: false },
      }),
      Underline,
      Highlight,
      TaskList,
      ChecklistItemExtension,
      CharacterCount,
      Markdown,
      ChecklistShortcut,
    ],
    content: initialContent,
    contentType: format,
    editable: !disabled,
    immediatelyRender: false,
    shouldRerenderOnTransaction: false,
  });

  React.useEffect(() => {
    if (!editor) return;
    const emit = ({ editor: current }: { editor: Editor }) => {
      const next = readValue(current, format);
      lastValue.current = next;
      onChange?.(next);
    };
    editor.on("update", emit);
    return () => {
      editor.off("update", emit);
    };
  }, [editor, format, onChange]);

  // The value from outside, when it isn't the one just typed.
  React.useEffect(() => {
    if (!editor || value === undefined || value === lastValue.current) return;
    lastValue.current = value;
    editor.commands.setContent(value, {
      emitUpdate: false,
      contentType: format,
    });
  }, [editor, value, format]);

  React.useEffect(() => {
    editor?.setEditable(!disabled, false);
  }, [editor, disabled]);

  React.useEffect(() => {
    if (!editor) return;
    editor.setOptions({
      editorProps: {
        attributes: {
          role: "textbox",
          "aria-multiline": "true",
          ...(id ? { id } : {}),
          ...(labelledBy ? { "aria-labelledby": labelledBy } : {}),
          ...(placeholder ? { "aria-placeholder": placeholder } : {}),
          ...(invalid ? { "aria-invalid": "true" } : {}),
          ...(disabled ? { "aria-disabled": "true" } : {}),
          class: cn(
            contentClassName,
            LAYOUT[layout].inset,
            disabled && "cursor-not-allowed",
          ),
        },
      },
    });
  }, [editor, id, labelledBy, placeholder, invalid, disabled, layout]);

  // Keep the caret above the on-screen keyboard as it opens.
  React.useEffect(() => {
    const viewport =
      typeof window === "undefined" ? null : window.visualViewport;
    if (!editor || !viewport) return;
    const reveal = () => {
      if (editor.isFocused) editor.commands.scrollIntoView();
    };
    viewport.addEventListener("resize", reveal);
    return () => viewport.removeEventListener("resize", reveal);
  }, [editor]);

  React.useImperativeHandle(
    ref,
    () => ({
      editor,
      focus: () => editor?.commands.focus(),
      getHTML: () => editor?.getHTML() ?? "",
      getJSON: () => editor?.getJSON(),
      getMarkdown: () => editor?.getMarkdown() ?? "",
    }),
    [editor],
  );

  const context = React.useMemo(
    () => ({
      editor,
      disabled,
      placeholder,
      minHeight,
      maxHeight,
      layout,
      labels: { ...translatedLabels, ...labelOverrides },
    }),
    [
      editor,
      disabled,
      placeholder,
      minHeight,
      maxHeight,
      layout,
      translatedLabels,
      labelOverrides,
    ],
  );

  return (
    <RichTextEditorContext.Provider value={context}>
      <div
        // The parts read the editor through useEditorState, which doesn't
        // notice the editor arriving after the first render: remount them.
        key={editor ? "ready" : "pending"}
        data-slot="rich-text-editor"
        className={cn("flex min-w-0 flex-col gap-2", className)}
        {...props}
      >
        {label && (
          <div className="flex items-center justify-between gap-2">
            <span
              id={labelId}
              className="text-sm leading-none font-medium select-none"
              onClick={() => editor?.commands.focus()}
            >
              {label}
            </span>
            <RichTextEditorWordCount
              className={cn(LAYOUT[layout].small, "items-center")}
            />
          </div>
        )}
        <div
          data-slot="rich-text-editor-box"
          data-invalid={invalid || undefined}
          data-disabled={disabled || undefined}
          className={cn(
            // `overflow-clip`, not hidden: the toolbar can still stick to the page.
            "border-input bg-background flex flex-col overflow-clip rounded-lg border shadow-xs transition-[color,box-shadow] motion-reduce:transition-none",
            "focus-within:border-primary-600 focus-within:ring-primary-100 focus-within:ring-3",
            "data-invalid:border-destructive data-invalid:ring-destructive/20 data-invalid:focus-within:border-destructive data-invalid:focus-within:ring-destructive/20 data-invalid:ring-3",
            "data-disabled:bg-muted data-disabled:cursor-not-allowed",
          )}
        >
          {children ?? (
            <>
              <RichTextEditorToolbar />
              <RichTextEditorContent />
              <RichTextEditorFooter />
            </>
          )}
        </div>
      </div>
    </RichTextEditorContext.Provider>
  );
}

// ─── Toolbar ────────────────────────────────────────────────────────────────

const TEXT_STYLES: TextStyle[] = [
  "paragraph",
  "quote",
  ...HEADING_LEVELS.map((level) => `h${level}` as const),
];

interface MarkControl {
  name: "bold" | "italic" | "underline" | "highlight";
  icon: LucideIcon;
}

const MARKS: MarkControl[] = [
  { name: "bold", icon: Bold },
  { name: "italic", icon: Italic },
  {
    name: "underline",
    icon: UnderlineIcon,
  },
  {
    name: "highlight",
    icon: Highlighter,
  },
];

interface ListControl {
  name: ListType;
  label: "bulletedList" | "numberedList" | "checklist";
  icon: LucideIcon;
}

const LISTS: ListControl[] = [
  {
    name: "bulletList",
    label: "bulletedList",
    icon: List,
  },
  {
    name: "orderedList",
    label: "numberedList",
    icon: ListOrdered,
  },
  {
    name: "taskList",
    label: "checklist",
    icon: ListChecks,
  },
];

function useToolbarState(editor: Editor | null) {
  return useEditorState({
    editor,
    selector: ({ editor: current }) =>
      current
        ? {
            bold: current.isActive("bold"),
            italic: current.isActive("italic"),
            underline: current.isActive("underline"),
            highlight: current.isActive("highlight"),
            bulletList: current.isActive("bulletList"),
            orderedList: current.isActive("orderedList"),
            taskList: current.isActive("taskList"),
            textStyle: textStyleOf(current),
            canUndo: current.can().undo(),
            canRedo: current.can().redo(),
          }
        : null,
  });
}

const ITEM_SELECTOR = "[data-toolbar-item]";

function toolbarItems(toolbar: HTMLElement) {
  return Array.from(
    toolbar.querySelectorAll<HTMLElement>(ITEM_SELECTOR),
  ).filter((item) => !(item as HTMLButtonElement).disabled);
}

/** One tab stop for the whole toolbar: the arrow keys move between its controls. */
function useRovingFocus(ref: React.RefObject<HTMLDivElement | null>) {
  // After every render: a control may have just been disabled.
  React.useEffect(() => {
    const toolbar = ref.current;
    if (!toolbar) return;
    const items = toolbarItems(toolbar);
    const all = toolbar.querySelectorAll<HTMLElement>(ITEM_SELECTOR);
    const current = items.find((item) => item.tabIndex === 0) ?? items[0];
    all.forEach((item) => {
      item.tabIndex = item === current ? 0 : -1;
    });
  });

  const onFocus = (event: React.FocusEvent<HTMLDivElement>) => {
    const target = (event.target as HTMLElement).closest<HTMLElement>(
      ITEM_SELECTOR,
    );
    if (!target || !ref.current) return;
    ref.current.querySelectorAll<HTMLElement>(ITEM_SELECTOR).forEach((item) => {
      item.tabIndex = item === target ? 0 : -1;
    });
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!ref.current) return;
    const keys = ["ArrowLeft", "ArrowRight", "Home", "End"];
    if (!keys.includes(event.key)) return;
    const items = toolbarItems(ref.current);
    const index = items.indexOf(
      (event.target as HTMLElement).closest<HTMLElement>(ITEM_SELECTOR)!,
    );
    if (index === -1) return;
    event.preventDefault();
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? items.length - 1
          : (index + (event.key === "ArrowRight" ? 1 : -1) + items.length) %
            items.length;
    items[next]?.focus();
  };

  return { onFocus, onKeyDown };
}

/** 44px touch targets that give a little on the narrowest screens; the rows
 *  wrap before any control would be cut off or hidden. */
const MOBILE_CONTROL = "h-11 min-w-9 max-w-11 flex-1 px-0";

/** Keeps the editor's selection when a toolbar button is pressed. */
const keepSelection = (event: React.MouseEvent) => event.preventDefault();

function ToolbarTooltip({
  label,
  children,
}: {
  label: string;
  children: React.ReactElement;
}) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

function ToolbarSeparator() {
  return (
    <Separator
      orientation="vertical"
      className="bg-border mx-1 h-5 self-center"
    />
  );
}

function RichTextEditorToolbar({ className }: { className?: string }) {
  const { editor, disabled, layout, labels } = useRichTextEditor();
  const state = useToolbarState(editor);
  const inactive = disabled || !editor;
  const desktopRef = React.useRef<HTMLDivElement>(null);
  const mobileRef = React.useRef<HTMLDivElement>(null);
  const desktopRoving = useRovingFocus(desktopRef);
  const mobileRoving = useRovingFocus(mobileRef);

  const run = (command: (editor: Editor) => void) => () => {
    if (editor && !inactive) command(editor);
  };

  const undo = run((e) => e.chain().focus().undo().run());
  const redo = run((e) => e.chain().focus().redo().run());
  const clear = run((e) =>
    e.chain().focus().unsetAllMarks().clearNodes().run(),
  );
  const toggleMark = (name: MarkControl["name"]) =>
    run((e) => {
      const chain = e.chain().focus();
      if (name === "bold") chain.toggleBold();
      if (name === "italic") chain.toggleItalic();
      if (name === "underline") chain.toggleUnderline();
      if (name === "highlight") chain.toggleHighlight();
      chain.run();
    });
  const setTextStyle = (style: TextStyle) => {
    if (!editor || inactive) return;
    const chain = editor.chain().focus();
    if (style === "quote") {
      chain.setParagraph().setBlockquote();
    } else {
      // A heading or paragraph picked in a quote leaves the quote.
      if (editor.isActive("blockquote")) chain.unsetBlockquote();
      if (style === "paragraph") chain.setParagraph();
      else chain.setHeading({ level: Number(style.slice(1)) as HeadingLevel });
    }
    chain.run();
  };

  const textStyleSelect = (mobile: boolean) => (
    <NativeSelect
      size="sm"
      data-toolbar-item=""
      aria-label={labels.textStyle}
      value={state?.textStyle ?? "paragraph"}
      disabled={inactive}
      onChange={(event) => setTextStyle(event.target.value as TextStyle)}
      className={mobile ? "min-w-24 flex-1 [&>select]:h-11!" : "w-35"}
    >
      {TEXT_STYLES.map((style) => (
        <NativeSelectOption key={style} value={style}>
          {style === "paragraph"
            ? labels.paragraph
            : style === "quote"
              ? labels.quote
              : labels.heading(Number(style.slice(1)))}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  );

  const iconButton = (
    label: string,
    Icon: LucideIcon,
    onClick: () => void,
    options: { disabled?: boolean; mobile?: boolean } = {},
  ) => (
    <ToolbarTooltip label={label}>
      <Button
        type="button"
        variant="ghost"
        size={options.mobile ? "icon-lg" : "icon-sm"}
        data-toolbar-item=""
        aria-label={label}
        disabled={inactive || options.disabled}
        onMouseDown={keepSelection}
        onClick={onClick}
        className={cn(options.mobile && MOBILE_CONTROL)}
      >
        <Icon
          className={options.mobile ? "size-5" : "size-4"}
          aria-hidden="true"
        />
      </Button>
    </ToolbarTooltip>
  );

  const toggle = (
    label: string,
    Icon: LucideIcon,
    pressed: boolean,
    onPress: () => void,
    mobile: boolean,
  ) => (
    <ToolbarTooltip key={label} label={label}>
      <Toggle
        size="sm"
        data-toolbar-item=""
        aria-label={label}
        pressed={pressed}
        disabled={inactive}
        onMouseDown={keepSelection}
        onPressedChange={onPress}
        className={cn(mobile && MOBILE_CONTROL)}
      >
        <Icon className={mobile ? "size-5" : "size-4"} aria-hidden="true" />
      </Toggle>
    </ToolbarTooltip>
  );

  const marks = (mobile: boolean) =>
    MARKS.map((mark) =>
      toggle(
        labels[mark.name],
        mark.icon,
        Boolean(state?.[mark.name]),
        toggleMark(mark.name),
        mobile,
      ),
    );

  const lists = (mobile: boolean) =>
    LISTS.map((list) =>
      toggle(
        labels[list.label],
        list.icon,
        Boolean(state?.[list.name]),
        run((e) => setListType(e, list.name)),
        mobile,
      ),
    );

  return (
    <>
      {/* From md: one row that wraps; nothing hides in a menu. */}
      <div
        ref={desktopRef}
        role="toolbar"
        aria-label={labels.toolbar}
        aria-disabled={inactive || undefined}
        data-slot="rich-text-editor-toolbar"
        onFocus={desktopRoving.onFocus}
        onKeyDown={desktopRoving.onKeyDown}
        className={cn(
          "border-border bg-soft-background flex-wrap items-center gap-1 border-b px-2 py-1.5",
          LAYOUT[layout].large,
          className,
        )}
      >
        {iconButton(labels.undo, Undo2, undo, {
          disabled: !state?.canUndo,
        })}
        {iconButton(labels.redo, Redo2, redo, {
          disabled: !state?.canRedo,
        })}
        <ToolbarSeparator />
        {textStyleSelect(false)}
        <ToolbarSeparator />
        {marks(false)}
        <ToolbarSeparator />
        {lists(false)}
        <span className="flex-1" />
        <Button
          type="button"
          variant="ghost"
          size="sm"
          data-toolbar-item=""
          disabled={inactive}
          onMouseDown={keepSelection}
          onClick={clear}
        >
          <RemoveFormatting data-icon="inline-start" aria-hidden="true" />
          {labels.clear}
        </Button>
      </div>

      {/* Below md: two rows of 44px controls, at the top of the note and
          staying in view while it scrolls. */}
      <div
        ref={mobileRef}
        role="toolbar"
        aria-label={labels.toolbar}
        aria-disabled={inactive || undefined}
        data-slot="rich-text-editor-toolbar"
        onFocus={mobileRoving.onFocus}
        onKeyDown={mobileRoving.onKeyDown}
        className={cn(
          "border-border bg-soft-background sticky top-0 z-10 flex-col gap-1 border-b px-2 py-1.5",
          LAYOUT[layout].small,
          className,
        )}
      >
        <div className="flex flex-wrap items-center gap-0.5">
          {textStyleSelect(true)}
          {iconButton(labels.undo, Undo2, undo, {
            disabled: !state?.canUndo,
            mobile: true,
          })}
          {iconButton(labels.redo, Redo2, redo, {
            disabled: !state?.canRedo,
            mobile: true,
          })}
          {iconButton(labels.clearFormatting, RemoveFormatting, clear, {
            mobile: true,
          })}
          <ToolbarSeparator />
          {iconButton(
            labels.hideKeyboard,
            ChevronDown,
            () => editor?.commands.blur(),
            { mobile: true },
          )}
        </div>
        <div className="flex flex-wrap items-center gap-0.5">
          {marks(true)}
          <ToolbarSeparator />
          {lists(true)}
        </div>
      </div>
    </>
  );
}

// ─── Content ────────────────────────────────────────────────────────────────

function RichTextEditorContent({ className }: { className?: string }) {
  const { editor, placeholder, minHeight, maxHeight, layout } =
    useRichTextEditor();
  const isEmpty = useEditorState({
    editor,
    selector: ({ editor: current }) => current?.isEmpty ?? true,
  });

  return (
    <div
      data-slot="rich-text-editor-content"
      className={cn(
        "relative flex min-h-0 flex-1 flex-col overflow-y-auto",
        minHeight === undefined && LAYOUT[layout].minHeight,
        maxHeight === undefined && "max-h-80",
        className,
      )}
      style={{ minHeight, maxHeight }}
    >
      {isEmpty && placeholder && (
        <p
          aria-hidden="true"
          className={cn(
            "text-placeholder-foreground pointer-events-none absolute top-3 text-base leading-6 select-none",
            LAYOUT[layout].placeholder,
          )}
        >
          {placeholder}
        </p>
      )}
      <EditorContent editor={editor} className="flex flex-1 flex-col" />
    </div>
  );
}

// ─── Footer ─────────────────────────────────────────────────────────────────

function RichTextEditorWordCount({ className }: { className?: string }) {
  const { editor, labels } = useRichTextEditor();
  const words = useEditorState({
    editor,
    selector: ({ editor: current }) =>
      current ? current.storage.characterCount.words() : 0,
  });
  return (
    <span
      data-slot="rich-text-editor-word-count"
      className={cn("text-soft-foreground text-xs tabular-nums", className)}
    >
      {labels.wordCount(words ?? 0)}
    </span>
  );
}

function RichTextEditorFooter({ className }: { className?: string }) {
  const { layout } = useRichTextEditor();
  return (
    <div
      data-slot="rich-text-editor-footer"
      className={cn(
        "border-soft-border bg-soft-background text-soft-foreground items-center justify-end gap-3 border-t px-4 py-2 text-xs",
        LAYOUT[layout].large,
        className,
      )}
    >
      <RichTextEditorWordCount />
    </div>
  );
}

export {
  RichTextEditor,
  RichTextEditorContent,
  RichTextEditorFooter,
  RichTextEditorToolbar,
  RichTextEditorWordCount,
  useRichTextEditor,
  type RichTextEditorHandle,
  type RichTextEditorLabels,
  type RichTextEditorLayout,
  type RichTextEditorProps,
};
