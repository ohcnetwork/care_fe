import { useState } from "react";
import { useInView } from "react-intersection-observer";
import { Page } from "react-pdf";

import { cn } from "@/lib/utils";

/**
 * One PDF page that pdf.js renders only while it is near the scrolled view,
 * so long documents open fast. Otherwise it holds the page's estimated size.
 */
export function LazyPdfPage({
  pageNumber,
  width,
  height,
  rotate,
  root,
  thumbnail = false,
  className,
  onLoadSuccess,
  onError,
}: {
  pageNumber: number;
  width: number;
  height: number;
  rotate: number;
  root: Element | null;
  thumbnail?: boolean;
  className?: string;
  onLoadSuccess?: (size: { width: number; height: number }) => void;
  /** Left out for thumbnails: a broken thumbnail leaves the pages readable. */
  onError?: () => void;
}) {
  // The page's own /Rotate, which the user's rotation adds to.
  const [ownRotation, setOwnRotation] = useState(0);
  const { ref, inView } = useInView({
    root,
    rootMargin: thumbnail ? "400px 0px" : "1200px 0px",
    // Full pages are dropped again once far from view, so long scans don't
    // pile up canvases; thumbnails are small enough to keep.
    triggerOnce: thumbnail,
    skip: !root,
  });

  return (
    <div
      ref={ref}
      data-page={thumbnail ? undefined : pageNumber}
      className={cn("relative shrink-0 overflow-hidden bg-white", className)}
      style={{ width, minHeight: height }}
    >
      {inView && (
        <Page
          pageNumber={pageNumber}
          width={width}
          rotate={rotate ? (ownRotation + rotate) % 360 : undefined}
          renderTextLayer={!thumbnail}
          renderAnnotationLayer={!thumbnail}
          loading={null}
          onLoadSuccess={(page) => {
            setOwnRotation(page.rotate);
            onLoadSuccess?.({
              width: page.originalWidth,
              height: page.originalHeight,
            });
          }}
          onLoadError={onError}
          onRenderError={onError}
        />
      )}
    </div>
  );
}
