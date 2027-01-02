import { Archive, Download, EllipsisVertical, Pencil } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/** The ⋯ menu of a file in a list: download, and for editors rename and archive. */
export function FileActionsMenu({
  label,
  onDownload,
  onRename,
  onArchive,
}: {
  label?: string;
  onDownload: () => void;
  onRename?: () => void;
  onArchive?: () => void;
}) {
  const { t } = useTranslation();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          className="text-muted-foreground"
          aria-label={label ?? t("more_actions")}
        >
          <EllipsisVertical />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-40">
        <DropdownMenuItem onSelect={onDownload}>
          <Download />
          {t("download")}
        </DropdownMenuItem>
        {onRename && (
          <DropdownMenuItem onSelect={onRename}>
            <Pencil />
            {t("rename")}
          </DropdownMenuItem>
        )}
        {onArchive && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={onArchive}>
              <Archive />
              {t("archive")}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
