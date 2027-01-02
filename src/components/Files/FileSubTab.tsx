import { keepPreviousData, useQuery } from "@tanstack/react-query";
import dayjs from "dayjs";
import {
  Download,
  FolderOpen,
  LayoutGrid,
  List,
  SearchIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Frame,
  FrameFooter,
  FrameHeader,
  FramePanel,
} from "@/components/ui/frame";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

import Pagination from "@/components/Common/Pagination";
import { FileActionsMenu } from "@/components/Files/FileActionsMenu";
import { ArchiveStatusFilter } from "@/components/Files/FileFilters";
import { FileGridCard } from "@/components/Files/FileGridCard";
import { FileListItem } from "@/components/Files/FileListItem";
import FileUploadDialog from "@/components/Files/FileUploadDialog";
import FileUploadDropdown from "@/components/Files/FileUploadDropdown";

import useFileManager from "@/hooks/useFileManager";
import useFileUpload from "@/hooks/useFileUpload";
import useFilters from "@/hooks/useFilters";
import { fileListSearch } from "@/lib/router/search/patient";

import { getPermissions } from "@/common/Permissions";

import query from "@/Utils/request/query";
import { formatDateTime } from "@/Utils/utils";
import { usePermissions } from "@/context/PermissionContext";
import { EncounterRead } from "@/types/emr/encounter/encounter";
import { PatientRead } from "@/types/emr/patient/patient";
import {
  BACKEND_ALLOWED_EXTENSIONS,
  FileReadMinimal,
  FileType,
} from "@/types/files/file";
import fileApi from "@/types/files/fileApi";

interface FilesTabProps {
  type: FileType.ENCOUNTER | FileType.PATIENT;
  encounter?: EncounterRead;
  patient?: PatientRead;
  associatingId: string;
  canEdit: boolean | undefined;
}

const PAGE_SIZE = 15;
const VIEW_PREFERENCE_KEY = "care.files.view";

type FilesView = "list" | "grid";

/** Splits files (newest first) into runs uploaded on the same day. */
function groupByDay(files: FileReadMinimal[]) {
  const groups: { day: string; files: FileReadMinimal[] }[] = [];
  for (const file of files) {
    const day = dayjs(file.created_date).format("YYYY-MM-DD");
    const last = groups[groups.length - 1];
    if (last?.day === day) last.files.push(file);
    else groups.push({ day, files: [file] });
  }
  return groups;
}

export const FilesPage = ({
  type,
  associatingId,
  patient,
  encounter,
  canEdit,
}: FilesTabProps) => {
  const { t } = useTranslation();
  const [openUploadDialog, setOpenUploadDialog] = useState(false);
  const [view, setView] = useState<FilesView>(() =>
    localStorage.getItem(VIEW_PREFERENCE_KEY) === "grid" ? "grid" : "list",
  );
  const { hasPermission } = usePermissions();
  const { qParams, updateQuery, updatePage } = useFilters({
    schema: fileListSearch,
    limit: PAGE_SIZE,
  });
  const page = Number(qParams.page) || 1;
  const [searchName, setSearchName] = useState(qParams.name);

  // Only typing needs a delay. A bookmarked name is ready on the first render.
  useEffect(() => {
    if (searchName === qParams.name) return;
    const timer = setTimeout(() => setSearchName(qParams.name), 500);
    return () => clearTimeout(timer);
  }, [qParams.name, searchName]);

  const { canViewClinicalData } = getPermissions(
    hasPermission,
    patient?.permissions ?? [],
  );
  const { canReadEncounterClinicalData, canReadEncounter } = getPermissions(
    hasPermission,
    encounter?.permissions ?? [],
  );
  const canAccess =
    type === "encounter"
      ? canReadEncounterClinicalData || canReadEncounter
      : canViewClinicalData;

  const queryParams = {
    file_type: type,
    associating_id: associatingId,
    name: searchName || undefined,
    is_archived: qParams.is_archived,
    ordering: "-created_date",
    limit: PAGE_SIZE,
    offset: (page - 1) * PAGE_SIZE,
  };

  const { data: files, isLoading: filesLoading } = useQuery({
    queryKey: ["files", type, associatingId, queryParams],
    queryFn: query(fileApi.list, { queryParams }),
    // A name edit can also reset pagination. Wait for the matching name.
    enabled: canAccess && searchName === qParams.name,
    placeholderData: keepPreviousData,
  });

  // The viewer moves through the files in the order the list shows them.
  const listedFiles =
    files?.results.map((file) => ({
      ...file,
      associating_id: associatingId,
    })) ?? [];

  const fileManager = useFileManager({
    type: type,
    uploadedFiles: listedFiles,
    title: t("files"),
    canEdit: !!canEdit,
  });

  const fileUpload = useFileUpload({
    type: type,
    multiple: true,
    allowedExtensions: BACKEND_ALLOWED_EXTENSIONS,
    allowNameFallback: false,
    compress: false,
  });

  useEffect(() => {
    if (
      fileUpload.files.length > 0 &&
      fileUpload.files[0] !== undefined &&
      !fileUpload.previewing
    ) {
      setOpenUploadDialog(true);
    } else {
      setOpenUploadDialog(false);
    }
  }, [fileUpload.files, fileUpload.previewing]);

  useEffect(() => {
    if (!openUploadDialog) {
      fileUpload.clearFiles();
    }
  }, [openUploadDialog]);

  const isFiltered = !!qParams.name || qParams.is_archived !== undefined;
  const totalCount = files?.count ?? 0;

  const changeView = (next: FilesView) => {
    setView(next);
    localStorage.setItem(VIEW_PREFERENCE_KEY, next);
  };

  const dayLabel = (day: string) => {
    if (dayjs(day).isSame(dayjs(), "day")) return t("today");
    if (dayjs(day).isSame(dayjs().subtract(1, "day"), "day")) {
      return t("yesterday");
    }
    return formatDateTime(day, "DD MMMM YYYY");
  };

  const actionsFor = (file: FileReadMinimal, withDownloadButton = false) => {
    const editable = canEdit && !file.is_archived;
    const download = () => fileManager.downloadFile(file, associatingId);
    return (
      <>
        {withDownloadButton && (
          <Button
            variant="ghost"
            size="icon-sm"
            className="hidden text-muted-foreground md:inline-flex"
            aria-label={t("download_file_name", {
              name: `${file.name}${file.extension}`,
            })}
            onClick={download}
          >
            <Download />
          </Button>
        )}
        <FileActionsMenu
          onDownload={download}
          onRename={
            editable
              ? () => fileManager.editFile(file, associatingId)
              : undefined
          }
          onArchive={
            editable
              ? () => fileManager.archiveFile(file, associatingId)
              : undefined
          }
        />
      </>
    );
  };

  return (
    <>
      {fileUpload.Dialogues}
      {fileManager.Dialogues}
      <FileUploadDialog
        open={openUploadDialog}
        onOpenChange={setOpenUploadDialog}
        fileUpload={fileUpload}
        associatingId={associatingId}
        type={type}
      />

      <Frame spacing="sm" className="min-w-0">
        <FrameHeader className="flex-row flex-wrap items-center gap-2">
          <InputGroup className="bg-background sm:w-auto sm:max-w-xs sm:flex-1">
            <InputGroupInput
              id="search-by-filename"
              name="name"
              aria-label={t("search_files")}
              placeholder={t("search_files")}
              value={qParams.name || ""}
              onChange={(e) => updateQuery({ name: e.target.value })}
            />
            <InputGroupAddon>
              <SearchIcon />
            </InputGroupAddon>
          </InputGroup>
          <ArchiveStatusFilter
            value={qParams.is_archived}
            onChange={(is_archived) => updateQuery({ is_archived })}
          />
          <ToggleGroup
            value={[view]}
            onValueChange={(values) => {
              const next = values[0];
              if (next === "list" || next === "grid") changeView(next);
            }}
            multiple={false}
            aria-label={t("view")}
            size="sm"
            spacing={1}
            className="rounded-lg bg-strong-background/60 p-0.5 ring-1 ring-border"
          >
            <ToggleGroupItem
              value="list"
              aria-label={t("list_view")}
              className="text-muted-foreground aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-sm data-pressed:bg-background"
            >
              <List />
            </ToggleGroupItem>
            <ToggleGroupItem
              value="grid"
              aria-label={t("grid_view")}
              className="text-muted-foreground aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-sm data-pressed:bg-background"
            >
              <LayoutGrid />
            </ToggleGroupItem>
          </ToggleGroup>
          {canEdit && (
            <div className="ml-auto">
              <FileUploadDropdown fileUpload={fileUpload} />
            </div>
          )}
        </FrameHeader>

        <FramePanel className="min-w-0 p-1.5 md:p-2">
          {filesLoading ? (
            <div
              className="space-y-2 p-1.5"
              role="status"
              aria-label={t("loading")}
            >
              {Array.from({ length: 5 }, (_, index) => (
                <Skeleton key={index} className="h-14 w-full" />
              ))}
            </div>
          ) : !files?.results.length ? (
            <Empty className="p-6 sm:p-10">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <FolderOpen />
                </EmptyMedia>
                <EmptyTitle>{t("no_files_found")}</EmptyTitle>
                <EmptyDescription>
                  {t(
                    isFiltered
                      ? "try_adjusting_your_filters_or_search"
                      : "no_files_found_description",
                  )}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="flex flex-col gap-2">
              {groupByDay(files.results).map((group) => (
                <section
                  key={group.day}
                  aria-label={dayLabel(group.day)}
                  className="flex flex-col"
                >
                  <h3 className="flex gap-1.5 px-2.5 pt-2 pb-1.5 text-xs font-semibold text-soft-foreground">
                    {dayLabel(group.day)}
                    <span className="font-medium text-placeholder-foreground">
                      {group.files.length}
                    </span>
                  </h3>
                  {view === "list" ? (
                    <ul className="flex flex-col">
                      {group.files.map((file) => (
                        <FileListItem
                          key={file.id}
                          file={file}
                          columns
                          dateFormat="hh:mm A"
                          onOpen={() =>
                            fileManager.viewFile(file, associatingId)
                          }
                          actions={actionsFor(file, true)}
                        />
                      ))}
                    </ul>
                  ) : (
                    <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(13rem,100%),1fr))] gap-3 px-1.5 pt-1 pb-2">
                      {group.files.map((file) => (
                        <FileGridCard
                          key={file.id}
                          file={file}
                          urlQuery={fileManager.getUrlQuery({
                            ...file,
                            associating_id: associatingId,
                          })}
                          onOpen={() =>
                            fileManager.viewFile(file, associatingId)
                          }
                          actions={actionsFor(file)}
                        />
                      ))}
                    </ul>
                  )}
                </section>
              ))}
            </div>
          )}
        </FramePanel>

        {totalCount > 0 && (
          <FrameFooter className="flex-row flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-muted-foreground">
              {t("files_result_range", {
                start: (page - 1) * PAGE_SIZE + 1,
                end: Math.min(page * PAGE_SIZE, totalCount),
                total: totalCount,
              })}
            </p>
            {totalCount > PAGE_SIZE && (
              <Pagination
                data={{ totalCount }}
                cPage={page}
                defaultPerPage={PAGE_SIZE}
                onChange={(page) => updatePage(page)}
                className=""
              />
            )}
          </FrameFooter>
        )}
      </Frame>
    </>
  );
};
