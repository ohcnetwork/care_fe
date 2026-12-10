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
  $getSelection,
  $isRangeSelection,
  $setSelection,
  COMMAND_PRIORITY_CRITICAL,
  KEY_ENTER_COMMAND,
} from "lexical";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import type { RichTextEditorProps } from "@/components/Common/RichTextEditor";
import { RichTextEditorToolbar } from "@/components/Common/RichTextEditorToolbar";
import { Textarea } from "@/components/ui/textarea";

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

export default function RichTextEditorContent({
  value,
  onChange,
  label,
  placeholder,
  disabled = false,
  autoFocus = false,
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
        if (!root.contains(document.activeElement)) return;
        const anchor = selection.anchorNode;
        const line = anchor instanceof Element ? anchor : anchor.parentElement;
        if (!line || !root.contains(line)) return;
        const top = viewport?.offsetTop ?? 0;
        const bottom = top + (viewport?.height ?? window.innerHeight);
        const box = line.getBoundingClientRect();
        if (box.top >= top && box.bottom <= bottom) return;
        // The whole editor when it fits above the keyboard, else the line.
        const fits = root.getBoundingClientRect().height <= bottom - top;
        (fits ? root : line).scrollIntoView({ block: "nearest" });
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

  // MDXEditor's own autoFocus can run before its content is on the page,
  // so focus from here once the editor has mounted.
  useEffect(() => {
    if (autoFocus && !disabled) {
      editor.current?.focus(undefined, { defaultSelection: "rootEnd" });
    }
  }, [autoFocus, disabled]);

  if (hasParseError) {
    return (
      <div className="space-y-2">
        <p role="status" className="text-sm text-muted-foreground">
          {t("rich_text_plain_text_fallback")}
        </p>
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
    <div ref={wrapper} className="rounded-lg border border-input bg-background">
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
        placeholder={placeholder}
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
        contentEditableClassName="prose prose-sm min-h-32 max-w-none px-3! py-2! text-foreground wrap-break-word focus:outline-none prose-p:my-2 prose-li:my-0 prose-ul:my-2 prose-ol:my-2 [&>:first-child]:mt-0 [&>:last-child]:mb-0"
        toMarkdownOptions={{ bullet: "-" }}
        plugins={[
          headingsPlugin(),
          listsPlugin(),
          quotePlugin(),
          linkPlugin(),
          thematicBreakPlugin(),
          markdownShortcutPlugin(),
          careToolbarPlugin(),
        ]}
      />
    </div>
  );
}
