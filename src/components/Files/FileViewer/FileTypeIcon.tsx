import { cn } from "@/lib/utils";

import {
  FILE_KIND_STYLES,
  FileKind,
} from "@/components/Files/FileViewer/fileKind";

const SIZES = {
  sm: "size-8 rounded-md [&_svg]:size-4",
  md: "size-9 rounded-lg [&_svg]:size-[18px]",
  lg: "size-11 rounded-lg [&_svg]:size-5",
};

/** The coloured tile that stands for a file's type in lists and the viewer. */
export function FileTypeIcon({
  kind,
  size = "md",
  className,
}: {
  kind: FileKind;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  const { icon: Icon, className: tone } = FILE_KIND_STYLES[kind];
  return (
    <span
      aria-hidden
      className={cn(
        "flex shrink-0 items-center justify-center",
        SIZES[size],
        tone,
        className,
      )}
    >
      <Icon />
    </span>
  );
}
