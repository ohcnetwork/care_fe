import { useQuery } from "@tanstack/react-query";
import { Archive } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

import { getFullFileName } from "@/components/Files/FileViewer/fileActions";
import {
  FILE_KIND_STYLES,
  getFileKind,
} from "@/components/Files/FileViewer/fileKind";
import {
  VIEWER_URL_STALE_TIME,
  ViewerFile,
  ViewerUrlQuery,
} from "@/components/Files/FileViewer/types";

/**
 * One file in the viewer's filmstrip. Images show a thumbnail only when their
 * link is already loaded, so the strip never fetches files on its own.
 */
export function ViewerStripTile({
  file,
  current,
  query,
  onSelect,
}: {
  file: ViewerFile;
  current: boolean;
  query: ViewerUrlQuery;
  onSelect: () => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const kind = getFileKind(file.extension, file.mime_type);
  const { icon: Icon, className: tone } = FILE_KIND_STYLES[kind];
  const { data: url } = useQuery({
    ...query,
    enabled: false,
    staleTime: VIEWER_URL_STALE_TIME,
  });
  const [thumbnailFailed, setThumbnailFailed] = useState(false);
  const thumbnail = kind === "image" && !thumbnailFailed ? url : undefined;

  useEffect(() => {
    if (current) {
      ref.current?.scrollIntoView({ block: "nearest", inline: "center" });
    }
  }, [current]);

  return (
    <button
      ref={ref}
      type="button"
      onClick={onSelect}
      aria-label={getFullFileName(file)}
      aria-current={current ? "true" : undefined}
      title={getFullFileName(file)}
      className={cn(
        "relative flex size-13 shrink-0 items-center justify-center overflow-hidden rounded-lg border outline-offset-2 transition-[border-color,opacity] hover:border-stronger-border focus-visible:outline-2 focus-visible:outline-ring [&_svg]:size-5",
        thumbnail ? "bg-neutral-950" : tone,
        current && "outline-2 outline-primary-600",
        file.is_archived && !current && "opacity-55",
      )}
    >
      {thumbnail ? (
        <img
          src={thumbnail}
          alt=""
          onError={() => setThumbnailFailed(true)}
          className="size-full object-cover"
          draggable={false}
        />
      ) : (
        <Icon aria-hidden />
      )}
      {file.is_archived && (
        <span className="absolute top-0.5 right-0.5 flex size-4 items-center justify-center rounded-sm bg-amber-100 text-amber-900 [&_svg]:size-2.5!">
          <Archive aria-hidden />
        </span>
      )}
    </button>
  );
}
