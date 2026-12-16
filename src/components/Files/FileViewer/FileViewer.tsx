import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  ChevronLeft,
  ChevronRight,
  Download,
  Ellipsis,
  ExternalLink,
  Info,
  PanelRight,
  Pencil,
  Printer,
  RefreshCw,
  RotateCw,
  TriangleAlert,
  X,
} from "lucide-react";
import {
  Suspense,
  lazy,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { cn } from "@/lib/utils";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Kbd } from "@/components/ui/kbd";

import AudioView from "@/components/Files/FileViewer/AudioView";
import {
  downloadFromUrl,
  getFullFileName,
  printPdfFromUrl,
} from "@/components/Files/FileViewer/fileActions";
import {
  DetailsPanelMode,
  FileDetailsPanel,
} from "@/components/Files/FileViewer/FileDetailsPanel";
import {
  FileKind,
  getFileKind,
  isDarkStageKind,
  normalizeExtension,
} from "@/components/Files/FileViewer/fileKind";
import { FileTypeIcon } from "@/components/Files/FileViewer/FileTypeIcon";
import ImageView from "@/components/Files/FileViewer/ImageView";
import TextView from "@/components/Files/FileViewer/TextView";
import {
  VIEWER_URL_STALE_TIME,
  ViewHandle,
  ViewerFile,
  ViewerUrlQuery,
} from "@/components/Files/FileViewer/types";
import { ViewerIconButton } from "@/components/Files/FileViewer/ViewerIconButton";
import { ViewerMessage } from "@/components/Files/FileViewer/ViewerMessage";
import { ViewerShortcutsDialog } from "@/components/Files/FileViewer/ViewerShortcutsDialog";
import { ViewerStripTile } from "@/components/Files/FileViewer/ViewerStripTile";

import { useIsMobile } from "@/hooks/use-mobile";
import useAuthUser from "@/hooks/useAuthUser";

import { formatDateTime, formatName } from "@/Utils/utils";

const PdfView = lazy(() => import("@/components/Files/FileViewer/PdfView"));

const DETAILS_PREFERENCE_KEY = "care.file-viewer.details";
// Storage serves only these inline; other types download when opened.
const NEW_TAB_KINDS: FileKind[] = ["image", "pdf"];

export interface FileViewerProps<T extends ViewerFile> {
  open: boolean;
  onClose: () => void;
  /** The files the arrows and filmstrip move through, in list order. */
  files: T[];
  /** The file to show when the viewer opens. */
  fileId?: string | null;
  /** Fetches a file's signed URL. Keep it stable (useCallback). */
  urlQuery: (file: T) => ViewerUrlQuery;
  /** Names the set of files, such as "Files" or "Attachments". */
  title?: string;
  onRename?: (file: T, name: string) => Promise<unknown>;
  onArchive?: (file: T, reason: string) => Promise<unknown>;
}

type ViewError = "load" | "unplayable" | null;

/**
 * Full-screen viewer for every file in CARE: images, PDFs, audio, video, CSV
 * and text. Arrows, the filmstrip and the keyboard move through `files`; the
 * details panel shows who added a file and lets editors rename or archive it.
 */
export function FileViewer<T extends ViewerFile>({
  open,
  onClose,
  files,
  fileId,
  urlQuery,
  title,
  onRename,
  onArchive,
}: FileViewerProps<T>) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const authUser = useAuthUser();
  const isMobile = useIsMobile();
  const viewRef = useRef<ViewHandle>(null);
  // The open file, for edits that finish after the user moved on.
  // Counts the files shown: each move to a file and each opening starts a
  // view session. A retry only reloads the view it started in.
  const viewSessionRef = useRef(0);

  const [currentId, setCurrentId] = useState<string | null>(fileId ?? null);
  const [openedFor, setOpenedFor] = useState<string | null | undefined>();
  const [snapshot, setSnapshot] = useState<T | null>(null);
  const [lastIndex, setLastIndex] = useState(0);
  const [changes, setChanges] = useState<Record<string, Partial<ViewerFile>>>(
    {},
  );
  const [mode, setMode] = useState<DetailsPanelMode>("details");
  const [detailsOpen, setDetailsOpen] = useState(
    () => localStorage.getItem(DETAILS_PREFERENCE_KEY) !== "closed",
  );
  const [sheetOpen, setSheetOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [viewError, setViewError] = useState<ViewError>(null);
  const [reloadKey, setReloadKey] = useState(0);
  // The URL pdf.js parsed in the open view; printing needs it to be this
  // view's URL. Cleared when the view changes, reloads or fails.
  const [parsedPdfUrl, setParsedPdfUrl] = useState<string | null>(null);

  // Opening the viewer (or asking for another file) starts at that file.
  const openKey = open ? (fileId ?? null) : undefined;
  if (openKey !== openedFor) {
    setOpenedFor(openKey);
    if (open) {
      setCurrentId(fileId ?? files[0]?.id ?? null);
      setChanges({});
      setMode("details");
      setSheetOpen(false);
      setViewError(null);
      setParsedPdfUrl(null);
    }
  }

  // Counts the panel's edit sessions: each move to another file and each
  // panel change starts one. An edit that finishes after its session ended
  // leaves the panel alone (as an archive form opened meanwhile).
  const editSessionRef = useRef(0);
  useEffect(() => {
    viewSessionRef.current += 1;
    editSessionRef.current += 1;
  }, [currentId, openedFor]);

  const changeMode = (next: DetailsPanelMode) => {
    editSessionRef.current += 1;
    setMode(next);
  };

  const index = files.findIndex((file) => file.id === currentId);
  const found = index >= 0 ? files[index] : null;
  // A file archived from here may drop out of the list; keep showing it.
  if (found && found !== snapshot) setSnapshot(found);
  if (index >= 0 && index !== lastIndex) setLastIndex(index);
  const base = found ?? (snapshot?.id === currentId ? snapshot : null);
  const current: T | null = base ? { ...base, ...changes[base.id] } : null;

  const prevIndex = index >= 0 ? index - 1 : lastIndex - 1;
  const nextIndex = index >= 0 ? index + 1 : lastIndex;
  const hasPrev = prevIndex >= 0 && prevIndex < files.length;
  const hasNext = nextIndex >= 0 && nextIndex < files.length;
  // A file archived from an "Active" list drops out of `files`; the one file
  // left is still somewhere to go.
  const multi = files.length > 1 || (index < 0 && files.length > 0);

  const kind = current
    ? getFileKind(current.extension, current.mime_type)
    : "other";
  const extension = normalizeExtension(current?.extension);
  const fullName = current ? getFullFileName(current) : "";
  const dark = isDarkStageKind(kind);
  const canRename = !!onRename && !current?.is_archived;
  const canArchive = !!onArchive && !current?.is_archived;
  const category =
    current?.file_category && current.file_category !== "unspecified"
      ? t(`file_category__${current.file_category}`)
      : null;
  const meta = [
    category,
    current?.uploaded_by && formatName(current.uploaded_by),
    current?.created_date &&
      formatDateTime(current.created_date, "DD MMM YYYY, hh:mm A"),
  ]
    .filter(Boolean)
    .join("  ·  ");

  const {
    data: url,
    isError: urlFailed,
    refetch: refetchUrl,
  } = useQuery({
    ...(current
      ? urlQuery(current)
      : { queryKey: ["file-viewer-url"], queryFn: async () => "" }),
    enabled: open && !!current,
    staleTime: VIEWER_URL_STALE_TIME,
    refetchOnWindowFocus: false,
    retry: 1,
  });

  // Fetch the neighbours' links so the arrows open them at once.
  const prefetchNeighbours = useEffectEvent(() => {
    [files[prevIndex], files[nextIndex]].forEach((file) => {
      if (!file) return;
      const options = urlQuery(file);
      queryClient
        .query({ ...options, staleTime: VIEWER_URL_STALE_TIME })
        .then((neighbourUrl) => {
          if (getFileKind(file.extension, file.mime_type) === "image") {
            new Image().src = neighbourUrl;
          }
        })
        .catch(() => undefined);
    });
  });
  useEffect(() => {
    if (open && currentId) prefetchNeighbours();
  }, [open, currentId]);

  const goTo = (target: number) => {
    const file = files[target];
    if (!file) return;
    // Picking the open file again keeps its view (and what it parsed).
    if (file.id !== currentId) setParsedPdfUrl(null);
    setCurrentId(file.id);
    changeMode("details");
    setViewError(null);
  };

  const setDetails = (value: boolean) => {
    setDetailsOpen(value);
    localStorage.setItem(DETAILS_PREFERENCE_KEY, value ? "open" : "closed");
  };

  const openPanel = (next: DetailsPanelMode) => {
    changeMode(next);
    if (isMobile) setSheetOpen(true);
    else setDetails(true);
  };

  const closePanel = () => {
    changeMode("details");
    if (isMobile) setSheetOpen(false);
    else setDetails(false);
  };

  const download = async () => {
    if (!current) return;
    const toastId = toast.loading(t("file_download_started"));
    try {
      const fileUrl = await queryClient.query({
        ...urlQuery(current),
        staleTime: VIEWER_URL_STALE_TIME,
      });
      await downloadFromUrl(fileUrl, fullName);
      toast.success(t("file_download_completed"), { id: toastId });
    } catch {
      toast.error(t("file_download_failed"), { id: toastId });
    }
  };

  const canPrint =
    kind === "pdf" && !!url && !urlFailed && parsedPdfUrl === url;
  const print = async () => {
    if (!canPrint || !url) return;
    try {
      await printPdfFromUrl(url);
    } catch {
      toast.error(t("print_failed"));
    }
  };

  const openInNewTab = () => {
    if (url) window.open(url, "_blank", "noopener,noreferrer");
  };

  const retry = async () => {
    const session = viewSessionRef.current;
    const { isError } = await refetchUrl();
    // The user may have moved on (and back) meanwhile; leave that view be.
    if (isError || viewSessionRef.current !== session) return;
    setViewError(null);
    setParsedPdfUrl(null);
    setReloadKey((key) => key + 1);
  };

  const rename =
    onRename && current
      ? async (name: string) => {
          const session = editSessionRef.current;
          await onRename(current, name);
          setChanges((all) => ({
            ...all,
            [current.id]: { ...all[current.id], name },
          }));
          if (editSessionRef.current === session) setMode("details");
        }
      : undefined;

  const archive =
    onArchive && current
      ? async (reason: string) => {
          const session = editSessionRef.current;
          await onArchive(current, reason);
          setChanges((all) => ({
            ...all,
            [current.id]: {
              ...all[current.id],
              is_archived: true,
              archive_reason: reason,
              archived_by: authUser,
              archived_datetime: new Date().toISOString(),
            },
          }));
          if (editSessionRef.current === session) setMode("details");
        }
      : undefined;

  // Listens on the document, so the keys keep working when focus falls to
  // the page (as when the focused arrow button becomes disabled).
  const handleKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || !current || shortcutsOpen) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target as HTMLElement;
    // Fields, media controls, menus and popovers keep their own keys.
    if (
      target.closest(
        "input, textarea, select, [contenteditable='true'], video, audio, [role='menu'], [data-slot='popover-content']",
      )
    ) {
      return;
    }
    const view = viewRef.current;
    const scrolling = !!target.closest("[data-viewer-scroll]");
    // Each action says whether it used the key; unused keys keep their
    // default, such as scrolling a focused document sideways.
    const actions: Record<string, () => boolean> = {
      ArrowLeft: () => !scrolling && hasPrev && (goTo(prevIndex), true),
      ArrowRight: () => !scrolling && hasNext && (goTo(nextIndex), true),
      "+": () => !!view && (view.zoomIn(), true),
      "=": () => !!view && (view.zoomIn(), true),
      "-": () => !!view && (view.zoomOut(), true),
      "0": () => !!view && (view.fit(), true),
      r: () => !!view && (view.rotate(1), true),
      R: () => !!view && (view.rotate(-1), true),
      a: () => !!view?.toggleAdjust && (view.toggleAdjust(), true),
      PageDown: () => !!view?.pageBy && (view.pageBy(1), true),
      PageUp: () => !!view?.pageBy && (view.pageBy(-1), true),
      i: () => {
        if (isMobile) setSheetOpen((value) => !value);
        else setDetails(!detailsOpen);
        return true;
      },
      d: () => (download(), true),
      p: () => canPrint && (print(), true),
      "?": () => (setShortcutsOpen(true), true),
    };
    if (actions[event.key]?.()) event.preventDefault();
  });
  useEffect(() => {
    if (!open) return;
    // Capture phase: parts of the dialog stop some keys from bubbling.
    document.addEventListener("keydown", handleKeyDown, true);
    return () => document.removeEventListener("keydown", handleKeyDown, true);
  }, [open]);

  const stage = () => {
    if (!current) return null;
    const key = `${current.id}-${reloadKey}`;
    const failed = () => {
      setParsedPdfUrl(null);
      setViewError("load");
    };

    if (viewError === "unplayable") {
      return (
        <ViewerMessage
          dark={dark}
          media={<FileTypeIcon kind={kind} size="lg" />}
          title={t("file_viewer_video_unplayable")}
          description={t("file_viewer_video_unplayable_description")}
        >
          <Button onClick={download}>
            <Download />
            {t("download")}
          </Button>
        </ViewerMessage>
      );
    }

    if (urlFailed || viewError) {
      return (
        <ViewerMessage
          dark={dark}
          media={
            <span className="flex size-13 items-center justify-center rounded-full bg-amber-100 text-amber-800 [&_svg]:size-6">
              <TriangleAlert aria-hidden />
            </span>
          }
          title={t("file_viewer_load_failed")}
          description={t("file_viewer_load_failed_description")}
        >
          <Button onClick={retry}>
            <RefreshCw />
            {t("try_again")}
          </Button>
          <Button
            variant="outline"
            className="text-foreground"
            onClick={download}
          >
            {t("download_instead")}
          </Button>
        </ViewerMessage>
      );
    }

    if (kind === "other") {
      return (
        <ViewerMessage
          media={
            <span className="relative flex h-28 w-22 items-end justify-center rounded-md border border-strong-border bg-background pb-3.5 text-sm font-bold tracking-wider text-muted-foreground shadow-lg">
              {extension.toUpperCase() || "?"}
              <span className="absolute -top-px -right-px size-6 rounded-tr-md rounded-bl-md border-b border-l border-strong-border bg-muted-background" />
            </span>
          }
          title={t("file_viewer_no_preview", {
            extension: extension.toUpperCase(),
          })}
          description={t("file_viewer_no_preview_description")}
        >
          <Button size="lg" onClick={download}>
            <Download />
            {t("download_file_name", { name: fullName })}
          </Button>
        </ViewerMessage>
      );
    }

    if (!url) {
      return (
        <div
          role="status"
          aria-label={t("loading")}
          className="absolute inset-0 flex items-center justify-center"
        >
          <span className="absolute top-0 left-0 h-0.5 w-1/3 animate-indeterminate bg-primary-600" />
          <div
            className={cn(
              "animate-pulse rounded-md",
              dark
                ? "h-3/5 w-2/5 max-w-md bg-white/10"
                : "aspect-[1/1.414] w-[min(560px,80%)] max-h-[85%] bg-neutral-200 dark:bg-neutral-800",
            )}
          />
        </div>
      );
    }

    switch (kind) {
      case "image":
        return (
          <ImageView
            key={key}
            ref={viewRef}
            url={url}
            alt={fullName}
            onError={failed}
          />
        );
      case "pdf":
        return (
          <Suspense fallback={null}>
            <PdfView
              key={key}
              ref={viewRef}
              url={url}
              onError={failed}
              onLoad={setParsedPdfUrl}
            />
          </Suspense>
        );
      case "audio":
        return (
          <AudioView
            key={key}
            url={url}
            title={fullName}
            subtitle={meta}
            onError={failed}
          />
        );
      case "video":
        return (
          <div className="absolute inset-0 flex items-center justify-center md:p-8">
            <video
              key={key}
              src={url}
              controls
              preload="metadata"
              aria-label={fullName}
              className="max-h-full max-w-full bg-black shadow-2xl shadow-black/60 md:rounded-lg"
              onError={(event) =>
                setViewError(
                  event.currentTarget.error?.code ===
                    MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED
                    ? "unplayable"
                    : "load",
                )
              }
            />
          </div>
        );
      case "csv":
      case "text":
        return <TextView key={key} url={url} format={kind} onError={failed} />;
    }
  };

  const panel = current && (
    <FileDetailsPanel
      file={current}
      kind={kind}
      mode={mode}
      onModeChange={changeMode}
      onRename={rename}
      onArchive={archive}
      onDownload={download}
      onShowShortcuts={() => setShortcutsOpen(true)}
      onClose={closePanel}
      className={
        isMobile
          ? "absolute inset-x-0 bottom-0 z-40 max-h-[85%] rounded-t-2xl shadow-[0_-16px_48px_rgba(0,0,0,0.3)]"
          : "w-85 shrink-0 border-l"
      }
    />
  );

  return (
    <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
      <DialogContent
        showCloseButton={false}
        onEscapeKeyDown={(event) => {
          if (mode !== "details") {
            event.preventDefault();
            changeMode("details");
          } else if (sheetOpen) {
            event.preventDefault();
            setSheetOpen(false);
          }
        }}
        className="top-0 left-0 flex h-dvh w-screen max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none bg-background p-0 ring-0 sm:max-w-none"
      >
        <header className="relative z-20 flex h-14 shrink-0 items-center gap-1 border-b bg-background px-1 md:h-15 md:gap-3 md:px-3">
          <ViewerIconButton
            label={t("close")}
            shortcut="Esc"
            className="size-11 md:size-9"
            onClick={onClose}
          >
            <ChevronLeft className="size-6! md:hidden" />
            <X className="hidden md:block" />
          </ViewerIconButton>
          <span aria-hidden className="hidden h-6 w-px bg-border md:block" />
          <FileTypeIcon kind={kind} className="hidden md:flex" />
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <div className="flex min-w-0 items-center gap-2">
              <DialogTitle className="truncate text-[15px] leading-5">
                {current?.name}
                {extension && (
                  <span className="font-medium text-soft-foreground">
                    .{extension}
                  </span>
                )}
              </DialogTitle>
              {current?.is_archived && (
                <Badge variant="amber" size="sm">
                  {t("archived")}
                </Badge>
              )}
            </div>
            <DialogDescription className="hidden truncate text-[13px] leading-[18px] md:block">
              {meta}
            </DialogDescription>
          </div>

          {multi && (
            <>
              <div className="hidden items-center md:flex">
                <ViewerIconButton
                  label={t("previous_file")}
                  shortcut="←"
                  disabled={!hasPrev}
                  onClick={() => goTo(prevIndex)}
                >
                  <ChevronLeft />
                </ViewerIconButton>
                <span className="min-w-16 text-center font-mono text-[13px] text-muted-foreground tabular-nums">
                  {index >= 0
                    ? t("position_of_count", {
                        position: index + 1,
                        count: files.length,
                      })
                    : "–"}
                </span>
                <ViewerIconButton
                  label={t("next_file")}
                  shortcut="→"
                  disabled={!hasNext}
                  onClick={() => goTo(nextIndex)}
                >
                  <ChevronRight />
                </ViewerIconButton>
              </div>
              <span
                aria-hidden
                className="hidden h-6 w-px bg-border md:block"
              />
            </>
          )}

          <div className="hidden items-center gap-1 md:flex">
            <Button
              variant="outline"
              size="sm"
              className="mr-1"
              onClick={download}
            >
              <Download />
              {t("download")}
            </Button>
            {kind === "pdf" && (
              <ViewerIconButton
                label={t("print")}
                shortcut="P"
                disabled={!canPrint}
                onClick={print}
              >
                <Printer />
              </ViewerIconButton>
            )}
            {NEW_TAB_KINDS.includes(kind) && (
              <ViewerIconButton
                label={t("open_in_new_tab")}
                disabled={!url}
                onClick={openInNewTab}
              >
                <ExternalLink />
              </ViewerIconButton>
            )}
            {(canRename || canArchive) && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="text-muted-foreground"
                    aria-label={t("more_actions")}
                  >
                    <Ellipsis />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-44">
                  {canRename && (
                    <DropdownMenuItem onSelect={() => openPanel("rename")}>
                      <Pencil />
                      {t("rename")}
                    </DropdownMenuItem>
                  )}
                  {canRename && canArchive && <DropdownMenuSeparator />}
                  {canArchive && (
                    <DropdownMenuItem
                      variant="destructive"
                      onSelect={() => openPanel("archive")}
                    >
                      <Archive />
                      {t("archive")}
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
          <span aria-hidden className="hidden h-6 w-px bg-border md:block" />
          <ViewerIconButton
            label={t("details")}
            shortcut="I"
            aria-pressed={detailsOpen}
            className="hidden aria-pressed:bg-muted-background aria-pressed:text-foreground md:inline-flex"
            onClick={() => setDetails(!detailsOpen)}
          >
            <PanelRight />
          </ViewerIconButton>
          <Button
            variant="ghost"
            size="icon"
            className="size-11 md:hidden"
            aria-label={t("details")}
            onClick={() => openPanel("details")}
          >
            <Info className="size-5!" />
          </Button>
        </header>

        {current?.is_archived && (
          <div className="flex shrink-0 items-start gap-2.5 border-b border-amber-200 bg-amber-50 px-4 py-2 text-[13px] text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
            <Archive className="mt-0.5 size-4 shrink-0" aria-hidden />
            <p className="min-w-0 flex-1">
              <span className="font-semibold">
                {current.archived_by
                  ? t("archived_by_name", {
                      name: formatName(current.archived_by),
                    })
                  : t("archived")}
              </span>
              {current.archived_datetime &&
                ` · ${formatDateTime(current.archived_datetime, "DD MMM YYYY, hh:mm A")}`}
              {current.archive_reason && ` · ${current.archive_reason}`}
            </p>
            <span className="hidden shrink-0 text-amber-800 lg:inline dark:text-amber-300">
              {t("file_viewer_archived_note")}
            </span>
          </div>
        )}

        <div className="relative flex min-h-0 flex-1">
          <main
            className={cn(
              "group/stage relative min-w-0 flex-1 overflow-hidden transition-colors duration-300",
              dark ? "bg-neutral-950" : "bg-neutral-100 dark:bg-neutral-900",
            )}
          >
            {stage()}
            {multi && kind !== "pdf" && (
              <>
                <Button
                  variant="outline"
                  size="icon-lg"
                  aria-label={t("previous_file")}
                  disabled={!hasPrev}
                  onClick={() => goTo(prevIndex)}
                  className="absolute top-1/2 left-4 z-10 hidden -translate-y-1/2 rounded-full opacity-0 transition-opacity group-hover/stage:opacity-100 focus-visible:opacity-100 disabled:hidden md:inline-flex"
                >
                  <ChevronLeft />
                </Button>
                <Button
                  variant="outline"
                  size="icon-lg"
                  aria-label={t("next_file")}
                  disabled={!hasNext}
                  onClick={() => goTo(nextIndex)}
                  className="absolute top-1/2 right-4 z-10 hidden -translate-y-1/2 rounded-full opacity-0 transition-opacity group-hover/stage:opacity-100 focus-visible:opacity-100 disabled:hidden md:inline-flex"
                >
                  <ChevronRight />
                </Button>
                {index >= 0 && (
                  <span className="absolute top-3 left-1/2 z-10 -translate-x-1/2 rounded-full bg-neutral-900/75 px-2.5 py-1 font-mono text-xs text-white tabular-nums md:hidden">
                    {index + 1} / {files.length}
                  </span>
                )}
              </>
            )}
          </main>
          {!isMobile && detailsOpen && panel}
          {isMobile && sheetOpen && (
            <>
              <button
                type="button"
                aria-label={t("hide_details")}
                className="absolute inset-0 z-30 bg-black/50"
                onClick={closePanel}
              />
              {panel}
            </>
          )}
        </div>

        {multi && (
          <footer className="hidden h-20 shrink-0 items-center gap-4 border-t bg-background px-4 md:flex">
            <div className="w-44 shrink-0">
              <p className="truncate text-[13px] font-semibold">
                {title ?? t("files")}
              </p>
              <p className="text-xs text-soft-foreground">
                {t("file_count", { count: files.length })}
              </p>
            </div>
            <div className="flex min-w-0 flex-1 justify-center">
              <div className="flex gap-2 overflow-x-auto p-1.5">
                {files.map((file, position) => (
                  <ViewerStripTile
                    key={file.id}
                    file={{ ...file, ...changes[file.id] }}
                    current={position === index}
                    query={urlQuery(file)}
                    onSelect={() => goTo(position)}
                  />
                ))}
              </div>
            </div>
            <div className="hidden w-44 shrink-0 items-center justify-end gap-1.5 text-xs text-soft-foreground lg:flex">
              <Kbd>←</Kbd>
              <Kbd>→</Kbd>
              {t("to_browse")}
            </div>
          </footer>
        )}

        <nav
          aria-label={t("file_actions")}
          className="flex h-16 shrink-0 items-center justify-around border-t bg-background px-1 md:hidden"
        >
          <Button
            variant="ghost"
            size="icon-lg"
            aria-label={t("previous_file")}
            disabled={!multi || !hasPrev}
            onClick={() => goTo(prevIndex)}
          >
            <ChevronLeft className="size-6!" />
          </Button>
          <Button
            variant="ghost"
            size="icon-lg"
            aria-label={t("download")}
            onClick={download}
          >
            <Download />
          </Button>
          {kind === "image" ? (
            <Button
              variant="ghost"
              size="icon-lg"
              aria-label={t("rotate_right")}
              onClick={() => viewRef.current?.rotate(1)}
            >
              <RotateCw />
            </Button>
          ) : (
            NEW_TAB_KINDS.includes(kind) && (
              <Button
                variant="ghost"
                size="icon-lg"
                aria-label={t("open_in_new_tab")}
                disabled={!url}
                onClick={openInNewTab}
              >
                <ExternalLink />
              </Button>
            )
          )}
          <Button
            variant="ghost"
            size="icon-lg"
            aria-label={t("details")}
            onClick={() => openPanel("details")}
          >
            <Info />
          </Button>
          <Button
            variant="ghost"
            size="icon-lg"
            aria-label={t("next_file")}
            disabled={!multi || !hasNext}
            onClick={() => goTo(nextIndex)}
          >
            <ChevronRight className="size-6!" />
          </Button>
        </nav>
        <ViewerShortcutsDialog
          open={shortcutsOpen}
          onOpenChange={setShortcutsOpen}
        />
      </DialogContent>
    </Dialog>
  );
}
