import { MoveHorizontal, RotateCw, ZoomIn, ZoomOut } from "lucide-react";
import {
  Ref,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { Document } from "react-pdf";
import "react-pdf/dist/Page/AnnotationLayer.css";
import "react-pdf/dist/Page/TextLayer.css";

import { cn } from "@/lib/utils";

import { Button } from "@/components/ui/button";

import { LazyPdfPage } from "@/components/Files/FileViewer/LazyPdfPage";
import { ViewHandle } from "@/components/Files/FileViewer/types";
import { useElementSize } from "@/components/Files/FileViewer/useElementSize";
import { ViewerIconButton } from "@/components/Files/FileViewer/ViewerIconButton";
import {
  ViewerToolbar,
  ViewerToolbarSeparator,
} from "@/components/Files/FileViewer/ViewerToolbar";

import "@/lib/pdfWorker";

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 4;
const PAGE_GAP = 20;
const THUMB_WIDTH = 84;

interface PdfViewProps {
  url: string;
  onError: () => void;
  /** Called with `url` once pdf.js has parsed it. */
  onLoad?: (url: string) => void;
  ref?: Ref<ViewHandle>;
}

/** Shows every page of a PDF in one scroll, with a page rail on wide screens. */
export default function PdfView({ url, onError, onLoad, ref }: PdfViewProps) {
  const { t } = useTranslation();
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  const [rail, setRail] = useState<HTMLElement | null>(null);
  const [frameRef, frame] = useElementSize<HTMLDivElement>();
  const [numPages, setNumPages] = useState(0);
  // Height over width of the first page, for the size of pages not drawn yet.
  const [ratio, setRatio] = useState(1.414);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  // What the reader is typing in the page box; null while it isn't focused.
  const [pageDraft, setPageDraft] = useState<string | null>(null);
  const frameRaf = useRef(0);
  const currentPageRef = useRef(1);

  const isNarrow = frame.width > 0 && frame.width < 768;
  const fitWidth = Math.max(
    240,
    Math.min(frame.width - (isNarrow ? 16 : 64), 880),
  );
  const pageWidth = Math.round(fitWidth * zoom);
  const sideways = rotation % 180 !== 0;
  const pageHeight = Math.round(pageWidth * (sideways ? 1 / ratio : ratio));
  const thumbHeight = Math.round(THUMB_WIDTH * (sideways ? 1 / ratio : ratio));

  const scrollToPage = useCallback(
    (page: number, behavior: ScrollBehavior = "smooth") => {
      const target = scroller?.querySelector(`[data-page="${page}"]`);
      target?.scrollIntoView({ behavior, block: "start" });
    },
    [scroller],
  );

  // The current page is the one crossing a line a third of the way down.
  const updateCurrentPage = useCallback(() => {
    cancelAnimationFrame(frameRaf.current);
    frameRaf.current = requestAnimationFrame(() => {
      if (!scroller) return;
      const line = scroller.scrollTop + scroller.clientHeight / 3;
      const pages = scroller.querySelectorAll<HTMLElement>("[data-page]");
      let page = 1;
      pages.forEach((element) => {
        if (element.offsetTop <= line) page = Number(element.dataset.page);
      });
      setCurrentPage(page);
    });
  }, [scroller]);

  useEffect(() => () => cancelAnimationFrame(frameRaf.current), []);

  useEffect(() => {
    currentPageRef.current = currentPage;
  }, [currentPage]);

  // Keep the current thumbnail in sight as the reader scrolls.
  useEffect(() => {
    rail
      ?.querySelector(`[data-thumb="${currentPage}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [rail, currentPage]);

  // Zooming and rotating keep the reader on the page they were reading.
  useEffect(() => {
    scrollToPage(currentPageRef.current, "instant");
  }, [zoom, rotation, scrollToPage]);

  const zoomBy = (factor: number) =>
    setZoom((z) =>
      Math.min(
        MAX_ZOOM,
        Math.max(MIN_ZOOM, Math.round(z * factor * 100) / 100),
      ),
    );

  useImperativeHandle(ref, () => ({
    zoomIn: () => zoomBy(1.25),
    zoomOut: () => zoomBy(1 / 1.25),
    fit: () => setZoom(1),
    rotate: (direction) => setRotation((r) => (r + direction * 90 + 360) % 360),
    pageBy: (delta) =>
      scrollToPage(Math.min(numPages, Math.max(1, currentPage + delta))),
  }));

  const goToTypedPage = () => {
    const page = Number(pageDraft);
    if (Number.isInteger(page) && page >= 1 && page <= numPages) {
      scrollToPage(page);
    }
    setPageDraft(null);
  };

  const pages = Array.from({ length: numPages }, (_, i) => i + 1);

  return (
    <Document
      file={url}
      // Report load errors through onLoadError instead of throwing them to
      // the page's error boundary.
      suspense={false}
      onLoadSuccess={(pdf) => {
        setNumPages(pdf.numPages);
        onLoad?.(url);
      }}
      onLoadError={onError}
      onSourceError={onError}
      loading={
        <div className="absolute inset-0 flex justify-center pt-7">
          <div
            className="aspect-[1/1.414] w-[min(560px,80%)] animate-pulse rounded-sm bg-neutral-200 dark:bg-neutral-800"
            role="status"
            aria-label={t("loading")}
          />
        </div>
      }
      error={<span />}
      className="absolute inset-0 flex"
    >
      {numPages > 1 && (
        <nav
          ref={setRail}
          aria-label={t("pages")}
          className="hidden w-32 shrink-0 flex-col items-center gap-4 overflow-y-auto border-r bg-soft-background py-5 md:flex"
        >
          {pages.map((page) => (
            <button
              key={page}
              type="button"
              data-thumb={page}
              aria-label={t("go_to_page_number", { page })}
              aria-current={page === currentPage ? "page" : undefined}
              onClick={() => scrollToPage(page)}
              className="group flex flex-col items-center gap-1.5 rounded-sm outline-offset-4 focus-visible:outline-2 focus-visible:outline-ring"
            >
              <LazyPdfPage
                pageNumber={page}
                width={THUMB_WIDTH}
                height={thumbHeight}
                rotate={rotation}
                onError={onError}
                root={rail}
                thumbnail
                className={cn(
                  "rounded-xs shadow-sm ring-1 ring-border transition-shadow group-hover:ring-stronger-border",
                  page === currentPage &&
                    "ring-2 ring-primary-600 group-hover:ring-primary-600",
                )}
              />
              <span
                className={cn(
                  "text-xs text-muted-foreground tabular-nums",
                  page === currentPage && "font-semibold text-foreground",
                )}
              >
                {page}
              </span>
            </button>
          ))}
        </nav>
      )}
      <div className="relative min-w-0 flex-1">
        <div
          ref={frameRef}
          aria-hidden
          className="absolute inset-x-0 top-0 h-0"
        />
        <div
          ref={setScroller}
          data-viewer-scroll
          onScroll={updateCurrentPage}
          className="absolute inset-0 overflow-auto"
        >
          <div
            className="flex min-w-fit flex-col items-center px-2 pt-2 pb-24 md:px-8 md:pt-7"
            style={{ gap: PAGE_GAP }}
          >
            {pages.map((page) => (
              <LazyPdfPage
                key={page}
                pageNumber={page}
                width={pageWidth}
                height={pageHeight}
                rotate={rotation}
                onError={onError}
                root={scroller}
                className="shadow-[0_1px_3px_rgba(0,0,0,0.12),0_10px_30px_-10px_rgba(0,0,0,0.2)]"
                onLoadSuccess={
                  page === 1
                    ? (size) => size.width && setRatio(size.height / size.width)
                    : undefined
                }
              />
            ))}
          </div>
        </div>

        {numPages > 0 && (
          <span className="absolute top-3 left-1/2 -translate-x-1/2 rounded-full bg-neutral-900/75 px-2.5 py-1 font-mono text-xs text-white tabular-nums md:hidden">
            {currentPage} / {numPages}
          </span>
        )}

        {numPages > 0 && (
          <ViewerToolbar label={t("document_tools")}>
            <ViewerIconButton
              label={t("zoom_out")}
              shortcut="−"
              side="top"
              disabled={zoom <= MIN_ZOOM}
              onClick={() => zoomBy(1 / 1.25)}
            >
              <ZoomOut />
            </ViewerIconButton>
            <Button
              variant="ghost"
              size="sm"
              className="w-16 px-0 font-mono text-xs font-medium tabular-nums"
              aria-label={t("fit_to_width")}
              onClick={() => setZoom(1)}
            >
              {Math.round(zoom * 100)}%
            </Button>
            <ViewerIconButton
              label={t("zoom_in")}
              shortcut="+"
              side="top"
              disabled={zoom >= MAX_ZOOM}
              onClick={() => zoomBy(1.25)}
            >
              <ZoomIn />
            </ViewerIconButton>
            <ViewerIconButton
              label={t("fit_to_width")}
              shortcut="0"
              side="top"
              onClick={() => setZoom(1)}
            >
              <MoveHorizontal />
            </ViewerIconButton>
            <ViewerToolbarSeparator />
            <ViewerIconButton
              label={t("rotate_right")}
              shortcut="R"
              side="top"
              onClick={() => setRotation((r) => (r + 90) % 360)}
            >
              <RotateCw />
            </ViewerIconButton>
            <ViewerToolbarSeparator />
            <form
              className="flex items-center gap-1.5 px-2 text-sm text-muted-foreground"
              onSubmit={(event) => {
                event.preventDefault();
                goToTypedPage();
              }}
            >
              {t("page")}
              <input
                aria-label={t("page_number")}
                inputMode="numeric"
                value={pageDraft ?? String(currentPage)}
                onChange={(event) => setPageDraft(event.target.value)}
                onBlur={goToTypedPage}
                onFocus={(event) => {
                  setPageDraft(String(currentPage));
                  event.target.select();
                }}
                className="h-7 w-10 rounded-md border border-input bg-background text-center font-mono text-xs text-foreground tabular-nums outline-ring focus-visible:outline-2"
              />
              {t("of_count", { count: numPages })}
            </form>
          </ViewerToolbar>
        )}
      </div>
    </Document>
  );
}
