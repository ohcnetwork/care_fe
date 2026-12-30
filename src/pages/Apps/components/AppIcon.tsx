import { LayoutGrid } from "lucide-react";
import { useState } from "react";

import { cn } from "@/lib/utils";

const SIZES = {
  sm: "size-10",
  md: "size-14",
  lg: "size-16",
  xl: "size-20 sm:size-28",
} as const;

interface AppIconProps {
  src?: string;
  alt?: string;
  size?: keyof typeof SIZES;
  className?: string;
}

/** An app's icon on a light squircle tile, as app stores show them. */
export function AppIcon({
  src,
  alt = "",
  size = "md",
  className,
}: AppIconProps) {
  const [erroredSrc, setErroredSrc] = useState<string>();
  const showImage = !!src && src !== erroredSrc;

  return (
    <div
      className={cn(
        "flex shrink-0 items-center justify-center overflow-hidden rounded-[22.5%] bg-white shadow-sm ring-1 ring-black/8 dark:ring-white/15",
        SIZES[size],
        className,
      )}
    >
      {showImage ? (
        <img
          src={src}
          alt={alt}
          className="size-full object-contain p-[12%]"
          onError={() => setErroredSrc(src)}
        />
      ) : (
        <LayoutGrid
          aria-hidden
          className="size-1/2 text-gray-400"
          strokeWidth={1.5}
        />
      )}
    </div>
  );
}
