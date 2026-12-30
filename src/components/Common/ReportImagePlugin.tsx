import {
  addExportVisitor$,
  addImportVisitor$,
  addLexicalNode$,
  readOnly$,
  realmPlugin,
  rootEditor$,
} from "@mdxeditor/editor";
import { useCellValue } from "@mdxeditor/gurx";
import {
  $addUpdateTag,
  $caretFromPoint,
  $createParagraphNode,
  $getNodeByKey,
  $getPreviousSelection,
  $getRoot,
  $getSelection,
  $insertNodeToNearestRootAtCaret,
  $isParagraphNode,
  $isRangeSelection,
  $isRootNode,
  DecoratorNode,
  HISTORY_MERGE_TAG,
  HISTORY_PUSH_TAG,
  type LexicalEditor,
  type NodeKey,
  type SerializedLexicalNode,
  SKIP_DOM_SELECTION_TAG,
} from "lexical";
import { type ReactNode, useCallback, useSyncExternalStore } from "react";

import { ReportImageFigure } from "@/components/Common/ReportImageFigure";

import {
  cleanReportImageCaption,
  parseReportImage,
  type ReportImageItem,
  reportImageSrc,
} from "@/Utils/reportImage";

class ReportImageNode extends DecoratorNode<ReactNode> {
  __images: ReportImageItem[];

  constructor(images: ReportImageItem[], key?: NodeKey) {
    super(key);
    this.__images = images;
  }

  static getType() {
    return "care-report-image";
  }

  static clone(node: ReportImageNode) {
    return new ReportImageNode(node.__images, node.__key);
  }

  static importJSON(
    node: SerializedLexicalNode & {
      images: { src: string; caption: string }[];
    },
  ) {
    if (node.images.length < 1 || node.images.length > 2)
      throw new Error("Invalid report image row");
    return new ReportImageNode(
      node.images.map(({ src, caption }) => {
        const layout = parseReportImage(src);
        if (!layout) throw new Error("Invalid report image reference");
        return { layout, caption: cleanReportImageCaption(caption) };
      }),
    );
  }

  exportJSON() {
    return {
      ...super.exportJSON(),
      images: this.__images.map(({ layout, caption }) => ({
        src: reportImageSrc(layout),
        caption,
      })),
    };
  }

  // Never pair across prose, a heading or an existing two-image row.
  getPairCandidate() {
    let next = this.getNextSibling();
    while ($isParagraphNode(next) && next.isEmpty())
      next = next.getNextSibling();
    return this.__images.length === 1 &&
      next instanceof ReportImageNode &&
      next.__images.length === 1
      ? next
      : null;
  }

  isInline() {
    return false;
  }

  createDOM() {
    return document.createElement("div");
  }

  exportDOM() {
    // HTML pasted outside CARE should carry captions, never signed URLs.
    const element = document.createElement("p");
    element.textContent = this.__images
      .map(({ caption }) => caption)
      .join(" · ");
    return { element };
  }

  updateDOM() {
    return false;
  }

  decorate(editor: LexicalEditor) {
    return (
      <EditableReportImage
        editor={editor}
        nodeKey={this.getKey()}
        images={this.__images}
      />
    );
  }
}

interface EditableReportImageProps {
  editor: LexicalEditor;
  nodeKey: NodeKey;
  images: ReportImageItem[];
}

function EditableReportImage({
  editor,
  nodeKey,
  images,
}: EditableReportImageProps) {
  const readOnly = useCellValue(readOnly$);
  // Inserting or moving another node need not re-decorate this one.
  const canPair = useSyncExternalStore(
    useCallback(
      (listener) => editor.registerUpdateListener(listener),
      [editor],
    ),
    () =>
      editor.getEditorState().read(() => {
        const node = $getNodeByKey(nodeKey);
        return node instanceof ReportImageNode && !!node.getPairCandidate();
      }),
  );
  if (readOnly) return <ReportImageFigure images={images} />;

  function edit(change: (node: ReportImageNode) => void) {
    if (!editor.isEditable()) return;
    editor.update(
      () => {
        const node = $getNodeByKey(nodeKey);
        if (node instanceof ReportImageNode) change(node);
      },
      // Keep focus on the user’s chosen control when committing a caption on blur.
      { discrete: true, tag: [HISTORY_PUSH_TAG, SKIP_DOM_SELECTION_TAG] },
    );
  }

  return (
    <ReportImageFigure
      images={images}
      onFocusEditor={() =>
        editor.getRootElement()?.focus({ preventScroll: true })
      }
      onChange={(items) =>
        edit((node) => {
          if (!items.length) return node.remove();
          node.getWritable().__images = items.map(({ layout, caption }) => ({
            layout,
            caption: cleanReportImageCaption(caption),
          }));
        })
      }
      onPair={
        canPair
          ? () =>
              edit((node) => {
                const next = node.getPairCandidate();
                if (!next) return;
                node.getWritable().__images = [
                  ...node.__images,
                  ...next.__images,
                ];
                next.remove();
              })
          : undefined
      }
      onSplit={() =>
        edit((node) => {
          const [first, second] = node.__images;
          if (!second) return;
          node.getWritable().__images = [first];
          node.insertAfter(new ReportImageNode([second]));
        })
      }
      onMove={(direction) =>
        edit((node) => {
          if (direction === "up") {
            node.getPreviousSibling()?.insertBefore(node);
            return;
          }
          const next = node.getNextSibling();
          if (
            !next ||
            ($isParagraphNode(next) && next.isEmpty() && !next.getNextSibling())
          )
            return;
          next.insertAfter(node);
          // Add the trailing caret target in the same undo step as the move.
          if (!node.getNextSibling()) node.insertAfter($createParagraphNode());
        })
      }
    />
  );
}

export function $insertReportImage(fileId: string, caption: string) {
  const layout = parseReportImage(
    reportImageSrc({ fileId, width: 75, align: "center" }),
  );
  if (!layout) return;

  $addUpdateTag(HISTORY_PUSH_TAG);
  const node = new ReportImageNode([
    { layout, caption: cleanReportImageCaption(caption) },
  ]);
  const selection = $getSelection() ?? $getPreviousSelection();
  if ($isRangeSelection(selection) && $getNodeByKey(selection.focus.key)) {
    // Split at the caret without deleting a range highlighted before opening the picker.
    $insertNodeToNearestRootAtCaret(
      node,
      $caretFromPoint(selection.focus, "next"),
      {
        $shouldSplit: () => false,
      },
    );
  } else {
    const root = $getRoot();
    const last = root.getLastChild();
    if ($isParagraphNode(last) && last.isEmpty()) last.insertBefore(node);
    else root.append(node);
  }
  const next = node.getNextSibling();
  const paragraph = $isParagraphNode(next)
    ? next
    : node.insertAfter($createParagraphNode());
  paragraph.selectStart();
}

export const reportImagePlugin = realmPlugin({
  postInit(realm) {
    const editor = realm.getValue(rootEditor$);
    if (!editor) return;
    // MDXEditor skips history on import. Seed it even for read-only reports
    // so the first figure edit after enabling can be undone before text focus.
    queueMicrotask(() => {
      if (realm.getValue(rootEditor$) !== editor) return;
      editor.update(() => $getRoot().markDirty(), {
        discrete: true,
        tag: [HISTORY_MERGE_TAG, SKIP_DOM_SELECTION_TAG],
      });
    });
  },
  init(realm) {
    realm.pub(addLexicalNode$, ReportImageNode);
    realm.pub(addImportVisitor$, {
      priority: 1,
      testNode: "paragraph",
      visitNode({ mdastNode, mdastParent, lexicalParent, actions }) {
        if (
          !$isRootNode(lexicalParent) ||
          mdastNode.type !== "paragraph" ||
          mdastNode.children.length < 1 ||
          mdastNode.children.length > 2
        ) {
          return actions.nextVisitor();
        }
        const images: ReportImageItem[] = [];
        for (const image of mdastNode.children) {
          if (image.type !== "image") return actions.nextVisitor();
          const layout = parseReportImage(image.url);
          if (!layout) return actions.nextVisitor();
          images.push({
            layout,
            caption: cleanReportImageCaption(image.alt ?? ""),
          });
        }
        lexicalParent.append(new ReportImageNode(images));
        // MDXEditor sees a final Markdown paragraph, but our decorator
        // replaces it. Leave a caret target below the row when reopening.
        if (mdastParent?.children.at(-1) === mdastNode)
          lexicalParent.append($createParagraphNode());
      },
    });
    realm.pub(addExportVisitor$, {
      testLexicalNode: (node): node is ReportImageNode =>
        node instanceof ReportImageNode,
      visitLexicalNode({ lexicalNode, mdastParent, actions }) {
        if (!(lexicalNode instanceof ReportImageNode)) return;
        actions.appendToParent(mdastParent, {
          type: "paragraph",
          children: lexicalNode.__images.map(({ layout, caption }) => ({
            type: "image" as const,
            url: reportImageSrc(layout),
            alt: caption,
          })),
        });
      },
    });
  },
});
