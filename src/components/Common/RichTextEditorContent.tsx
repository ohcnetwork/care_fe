import {
  addTopAreaChild$,
  createRootEditorSubscription$,
  headingsPlugin,
  linkPlugin,
  listsPlugin,
  markdownShortcutPlugin,
  MDXEditor,
  type MDXEditorMethods,
  quotePlugin,
  realmPlugin,
  thematicBreakPlugin,
} from "@mdxeditor/editor";
import "@mdxeditor/editor/style.css";
import {
  $getRoot,
  $getSelection,
  $isDecoratorNode,
  $isElementNode,
  $isRangeSelection,
  $setSelection,
  COMMAND_PRIORITY_CRITICAL,
  KEY_ENTER_COMMAND,
  type LexicalNode,
} from "lexical";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { ReportImageContext } from "@/components/Common/reportImageContext";
import { reportImagePlugin } from "@/components/Common/ReportImagePlugin";
import type { RichTextEditorProps } from "@/components/Common/RichTextEditor";
import { RichTextEditorToolbar } from "@/components/Common/RichTextEditorToolbar";
import { ReportEnhanceContext } from "@/components/Common/useReportEnhance";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

import { cn } from "@/lib/utils";

const careToolbarPlugin = realmPlugin({
  init(realm) {
    realm.pub(addTopAreaChild$, RichTextEditorToolbar);
    realm.pub(createRootEditorSubscription$, (editor) =>
      editor.registerCommand(
        KEY_ENTER_COMMAND,
        (event) => {
          if (
            !(event instanceof KeyboardEvent) ||
            event.isComposing ||
            editor.isComposing()
          )
            return false;
          const root = editor.getRootElement();
          const domSelection = root?.ownerDocument.getSelection();
          const selection = $getSelection();
          if (
            root &&
            root.ownerDocument.activeElement === root &&
            domSelection?.isCollapsed &&
            domSelection.rangeCount > 0 &&
            root.contains(domSelection.anchorNode) &&
            root.contains(domSelection.focusNode) &&
            $isRangeSelection(selection) &&
            !selection.isCollapsed()
          ) {
            // Arrow keys can move the native caret before selectionchange
            // reaches Lexical. Enter must use that caret, not an older range.
            const nextSelection = selection.clone();
            nextSelection.applyDOMRange(domSelection.getRangeAt(0));
            if (!selection.is(nextSelection)) $setSelection(nextSelection);
          }
          return false;
        },
        COMMAND_PRIORITY_CRITICAL,
      ),
    );
  },
});

/**
 * Shows the placeholder on the empty line itself, so it starts where the caret
 * does, in a quote, a heading or a list as much as in a paragraph. MDXEditor's
 * own placeholder is a box over the top-left corner of the note.
 */
const notePlaceholderPlugin = realmPlugin<{ text?: string }>({
  init(realm, params) {
    const text = params?.text;
    if (!text) return;
    realm.pub(createRootEditorSubscription$, (editor) => {
      let marked: HTMLElement | null = null;
      const mark = () => {
        const line = editor.getEditorState().read(() => {
          const root = $getRoot();
          // No text, and nothing but empty lines: no divider, no table.
          if (root.getTextContent().trim()) return null;
          let empty = true;
          const visit = (node: LexicalNode) => {
            if ($isDecoratorNode(node)) empty = false;
            if ($isElementNode(node)) node.getChildren().forEach(visit);
          };
          visit(root);
          if (!empty) return null;
          // A block of text: a paragraph, heading, quote or list item.
          const isLine = (node: LexicalNode) =>
            node !== root &&
            $isElementNode(node) &&
            !node.isInline() &&
            node
              .getChildren()
              .every((child) => !$isElementNode(child) || child.isInline());
          const selection = $getSelection();
          let target: LexicalNode | null = $isRangeSelection(selection)
            ? selection.anchor.getNode()
            : null;
          while (target && !isLine(target)) target = target.getParent();
          if (!target) {
            const findFirst = (node: LexicalNode) => {
              if (target) return;
              if (isLine(node)) target = node;
              else if ($isElementNode(node))
                node.getChildren().forEach(findFirst);
            };
            findFirst(root);
          }
          return target ? editor.getElementByKey(target.getKey()) : null;
        });
        if (line === marked) return;
        marked?.removeAttribute("data-placeholder");
        line?.setAttribute("data-placeholder", text);
        marked = line;
      };
      const root = editor.getRootElement();
      root?.setAttribute("aria-placeholder", text);
      const unregister = editor.registerUpdateListener(mark);
      mark();
      return () => {
        unregister();
        marked?.removeAttribute("data-placeholder");
      };
    });
  },
});

/** The placeholder on the empty line: a float of no height keeps the caret at
 *  its start; a checklist item draws its box with ::before, so it uses ::after
 *  past the box instead. */
const placeholderClassName = cn(
  "[&_[data-placeholder]:not([role=checkbox])]:before:pointer-events-none [&_[data-placeholder]:not([role=checkbox])]:before:float-left [&_[data-placeholder]:not([role=checkbox])]:before:h-0 [&_[data-placeholder]:not([role=checkbox])]:before:font-normal [&_[data-placeholder]:not([role=checkbox])]:before:text-placeholder-foreground [&_[data-placeholder]:not([role=checkbox])]:before:content-[attr(data-placeholder)]",
  "[&_[data-placeholder][role=checkbox]]:after:pointer-events-none [&_[data-placeholder][role=checkbox]]:after:absolute [&_[data-placeholder][role=checkbox]]:after:start-6 [&_[data-placeholder][role=checkbox]]:after:top-0 [&_[data-placeholder][role=checkbox]]:after:whitespace-nowrap [&_[data-placeholder][role=checkbox]]:after:text-placeholder-foreground [&_[data-placeholder][role=checkbox]]:after:content-[attr(data-placeholder)]",
);

/** The caret's box: on an empty line it has none, so its line's. */
function caretBox(selection: Selection) {
  if (!selection.rangeCount) return undefined;
  const box = selection.getRangeAt(0).getBoundingClientRect();
  if (box.height > 0) return box;
  const anchor = selection.anchorNode;
  const line = anchor instanceof Element ? anchor : anchor?.parentElement;
  return line?.getBoundingClientRect();
}

const CARET_MARGIN = 16;

/** Scrolls what holds the caret, inside out (the editor's own content, the
 *  areas around it, then the page), each just enough to show it between
 *  `top` and `bottom`. */
function revealCaret(selection: Selection, top: number, bottom: number) {
  const scrollers: Element[] = [];
  for (
    let node = selection.anchorNode?.parentElement ?? null;
    node && node !== document.documentElement;
    node = node.parentElement
  ) {
    const { overflowY } = getComputedStyle(node);
    if (
      /auto|scroll/.test(overflowY) &&
      node.scrollHeight > node.clientHeight
    ) {
      scrollers.push(node);
    }
  }
  if (document.scrollingElement) scrollers.push(document.scrollingElement);
  for (const scroller of scrollers) {
    const caret = caretBox(selection);
    if (!caret) return;
    const isPage = scroller === document.scrollingElement;
    const area = isPage ? undefined : scroller.getBoundingClientRect();
    const from = Math.max(top, area?.top ?? top);
    const to = Math.min(bottom, area?.bottom ?? bottom);
    const by =
      caret.bottom > to
        ? caret.bottom - to + CARET_MARGIN
        : caret.top < from
          ? caret.top - from - CARET_MARGIN
          : 0;
    if (by) scroller.scrollTop += by;
  }
}

export default function RichTextEditorContent({
  value,
  onChange,
  label,
  placeholder,
  disabled = false,
  reportImages,
  reportAssistant,
}: RichTextEditorProps) {
  const { t } = useTranslation();
  const editor = useRef<MDXEditorMethods>(null);
  const [initialValue] = useState(value);
  const lastValue = useRef(value);
  const [hasParseError, setHasParseError] = useState(false);
  const wrapper = useRef<HTMLDivElement>(null);

  // When a phone's keyboard opens it resizes the page, and the line being
  // typed can end up under it. (Lexical keeps the caret in view as the text
  // changes, not as the page resizes.) The browser often scrolls it into view
  // itself: step in only once the keyboard has settled, and only if the line
  // is still hidden, so the page moves at most once.
  useEffect(() => {
    const viewport = window.visualViewport;
    const target = viewport ?? window;
    let timer = 0;
    const reveal = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const root = wrapper.current;
        const selection = document.getSelection();
        if (!root || !selection?.anchorNode) return;
        // In a drawer, the drawer keeps the caret's line in view, scrolling
        // only its own content: both at once would fight, and this one can
        // scroll the locked page behind it.
        if (root.closest('[data-slot="drawer-popup"]')) return;
        if (!root.contains(document.activeElement)) return;
        if (!root.contains(selection.anchorNode)) return;
        const top = viewport?.offsetTop ?? 0;
        const bottom = top + (viewport?.height ?? window.innerHeight);
        const caret = caretBox(selection);
        if (!caret || (caret.top >= top && caret.bottom <= bottom)) return;
        // The whole editor when it fits above the keyboard; then the caret
        // itself, which in a long paragraph can be far from its line's edges.
        if (root.getBoundingClientRect().height <= bottom - top) {
          root.scrollIntoView({ block: "nearest" });
        }
        revealCaret(selection, top, bottom);
      }, 150);
    };
    target.addEventListener("resize", reveal);
    return () => {
      window.clearTimeout(timer);
      target.removeEventListener("resize", reveal);
    };
  }, []);

  useEffect(() => {
    if (lastValue.current !== value) {
      lastValue.current = value;
      editor.current?.setMarkdown(value);
    }
  }, [value]);

  if (hasParseError) {
    return (
      <div className="space-y-2">
        <p role="status" className="text-sm text-muted-foreground">
          {t("rich_text_plain_text_fallback")}
        </p>
        {!disabled &&
          reportImages?.acknowledge &&
          reportImages.incoming?.reportId === reportImages.reportId && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={reportImages.acknowledge}
            >
              {t("report_image_keep_attachment")}
            </Button>
          )}
        <Textarea
          aria-label={label}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          disabled={disabled}
          className="min-h-32"
        />
      </div>
    );
  }

  return (
    <div
      ref={wrapper}
      data-disabled={disabled || undefined}
      className="rounded-lg border border-input bg-background shadow-xs transition-[color,box-shadow] focus-within:border-primary-600 focus-within:ring-3 focus-within:ring-primary-100 data-disabled:cursor-not-allowed data-disabled:bg-muted motion-reduce:transition-none"
    >
      <ReportImageContext.Provider value={reportImages ?? null}>
        <ReportEnhanceContext.Provider value={reportAssistant}>
          <MDXEditor
            ref={editor}
            markdown={initialValue}
            onChange={(markdown, initialMarkdownNormalize) => {
              if (disabled || initialMarkdownNormalize) return;
              lastValue.current = markdown;
              onChange(markdown);
            }}
            onError={() => setHasParseError(true)}
            readOnly={disabled}
            suppressHtmlProcessing
            translation={(key, defaultValue, interpolations) =>
              key === "contentArea.editableMarkdown"
                ? label
                : t(`rich_text_editor.${key}`, {
                    defaultValue,
                    ...interpolations,
                  })
            }
            className="font-sans! [--font-body:var(--font-sans)]"
            // Like Textarea: 16px text on a phone, so iOS does not zoom; 14px from
            // md. It starts at about three lines and grows to 320px, then scrolls.
            contentEditableClassName={cn(
              "prose prose-base max-h-80 min-h-20 max-w-none overflow-y-auto px-3! py-2! text-foreground wrap-break-word focus:outline-none md:prose-sm prose-p:my-2 prose-li:my-0 prose-ul:my-2 prose-ol:my-2 [&>:first-child]:mt-0 [&>:last-child]:mb-0",
              placeholderClassName,
            )}
            toMarkdownOptions={{ bullet: "-" }}
            plugins={[
              ...(reportImages ? [reportImagePlugin()] : []),
              headingsPlugin(),
              listsPlugin(),
              quotePlugin(),
              linkPlugin(),
              thematicBreakPlugin(),
              markdownShortcutPlugin(),
              careToolbarPlugin(),
              notePlaceholderPlugin({ text: placeholder }),
            ]}
          />
        </ReportEnhanceContext.Provider>
      </ReportImageContext.Provider>
    </div>
  );
}
