import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useInView } from "react-intersection-observer";
import { Document, Page } from "react-pdf";

import { Skeleton } from "@/components/ui/skeleton";

import PrintLoading from "@/CAREUI/misc/PrintLoading";

import "react-pdf/dist/Page/TextLayer.css";

import { getScrollParent } from "@/Utils/getScrollParent";
import "@/lib/pdfWorker";

const MAX_PAGE_WIDTH = 900;

function PreviewPage({
  pageNumber,
  width,
  scrollParent,
  shortDocument,
}: {
  pageNumber: number;
  width: number;
  scrollParent: HTMLElement | null;
  shortDocument: boolean;
}) {
  const { ref, inView } = useInView({
    // The desktop shell clips pages before the viewport margin can see them.
    root: scrollParent,
    rootMargin: "1200px 0px",
    skip: shortDocument,
    initialInView: pageNumber === 1,
    fallbackInView: true,
  });
  const lowResolution = !shortDocument && !inView;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [placeholder, setPlaceholder] = useState<string>();

  return (
    <div ref={ref} className="mx-auto" style={{ width }}>
      <Page
        pageNumber={pageNumber}
        width={width}
        renderAnnotationLayer={false}
        // Keep the text layer and accessibility tree on every page. Only
        // nearby pages need full-size bitmaps. Printing uses the original PDF.
        devicePixelRatio={lowResolution ? 0.1 : undefined}
        canvasRef={canvasRef}
        onRenderSuccess={() => {
          // react-pdf hides the canvas while it draws the page again at full
          // resolution. Keep the small bitmap to show behind it until then.
          if (lowResolution && canvasRef.current) {
            setPlaceholder(canvasRef.current.toDataURL());
          }
        }}
        loading={
          <Skeleton className="mx-auto mb-6 aspect-210/297 w-full rounded-md" />
        }
        className="isolate mb-6 overflow-hidden rounded-sm bg-white shadow-xl"
      >
        {placeholder && (
          <img
            src={placeholder}
            alt=""
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 -z-10 size-full"
          />
        )}
      </Page>
    </div>
  );
}

export default function PdfPages({ url }: { url: string }) {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement>(null);
  const [scrollParent, setScrollParent] = useState<HTMLElement | null>(null);
  const [width, setWidth] = useState<number>();
  const [pageCount, setPageCount] = useState(0);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const observer = new ResizeObserver(([entry]) => {
      setWidth(entry.contentRect.width);
      setScrollParent(getScrollParent(container));
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={containerRef} className="w-full">
      <Document
        file={url}
        suspense={false}
        onLoadSuccess={({ numPages }) => setPageCount(numPages)}
        loading={<PrintLoading />}
        error={
          <p className="py-16 text-center text-sm text-red-600">
            {t("error_loading_pdf")}
          </p>
        }
      >
        {width !== undefined &&
          Array.from({ length: pageCount }, (_, i) => (
            <PreviewPage
              key={i}
              pageNumber={i + 1}
              width={Math.min(width, MAX_PAGE_WIDTH)}
              scrollParent={scrollParent}
              shortDocument={pageCount <= 3}
            />
          ))}
      </Document>
    </div>
  );
}
