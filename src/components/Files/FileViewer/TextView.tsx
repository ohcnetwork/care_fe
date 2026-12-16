import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { parseCsv } from "@/components/Files/FileViewer/parseCsv";

// Previews read at most this much of a file; the rest is a download away.
const MAX_BYTES = 1024 * 1024;

/**
 * Reads the first MAX_BYTES of the file at `url`, stopping the download there.
 * Errors are silent: the viewer shows its own message instead of a toast.
 */
async function readStart(url: string, signal: AbortSignal) {
  try {
    const response = await fetch(url, { signal });
    if (!response.ok || !response.body) throw new Error(response.statusText);
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (size <= MAX_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.length;
    }
    const cut = size > MAX_BYTES;
    if (cut) await reader.cancel();
    const text = await new Blob(chunks as BlobPart[])
      .slice(0, MAX_BYTES)
      .text();
    return { text, cut };
  } catch (error) {
    throw Object.assign(
      error instanceof Error ? error : new Error(String(error)),
      { silent: true },
    );
  }
}
const MAX_ROWS = 500;
// No overlapping repeats, so long cells can't make it backtrack.
const NUMBER = /^-?(?:\d[\d,]*(?:\.\d+)?|\.\d+)%?$/;
// Wide files (thousands of columns) would mean millions of cells.
const MAX_COLUMNS = 50;

/** A read-only preview of a CSV (as a table) or plain-text file. */
export default function TextView({
  url,
  format,
  onError,
}: {
  url: string;
  format: "csv" | "text";
  onError: () => void;
}) {
  const { t } = useTranslation();
  const { data, isError } = useQuery({
    queryKey: ["file-viewer-text", url],
    queryFn: ({ signal }) => readStart(url, signal),
    staleTime: Infinity,
    retry: false,
  });

  useEffect(() => {
    if (isError) onError();
  }, [isError, onError]);

  if (!data) {
    return (
      <div className="absolute inset-0 flex justify-center p-6 md:pt-7">
        <div
          role="status"
          aria-label={t("loading")}
          className="h-3/4 w-full max-w-4xl animate-pulse rounded-xl bg-neutral-200 dark:bg-neutral-800"
        />
      </div>
    );
  }

  if (format === "text") {
    return (
      <div
        data-viewer-scroll
        className="absolute inset-0 overflow-auto p-2 md:px-8 md:pt-7 md:pb-8"
      >
        <div className="mx-auto max-w-4xl rounded-xl border bg-background shadow-sm">
          {data.cut && (
            <p className="border-b px-4 py-2 text-xs text-soft-foreground">
              {t("text_preview_cut")}
            </p>
          )}
          <pre className="p-4 font-mono text-[13px] leading-6 break-words whitespace-pre-wrap md:p-6">
            {data.text}
          </pre>
        </div>
      </div>
    );
  }

  const parsed = parseCsv(data.text, MAX_ROWS + 1);
  // When the read stopped inside a row, that row is cut short: drop it.
  const rows =
    data.cut && parsed.partial ? parsed.rows.slice(0, -1) : parsed.rows;
  const truncated = parsed.truncated || data.cut;
  const [header = [], ...body] = rows;
  const allColumns = Math.max(header.length, ...body.map((r) => r.length));
  const columnCount = Math.min(allColumns, MAX_COLUMNS);
  const numeric = Array.from({ length: columnCount }, (_, column) => {
    const values = body.map((r) => r[column]?.trim()).filter(Boolean);
    return values.length > 0 && values.every((v) => NUMBER.test(v));
  });
  const shownRows = body.slice(0, MAX_ROWS);

  return (
    <div className="absolute inset-0 flex items-start justify-center p-2 md:px-8 md:pt-7 md:pb-8">
      <div className="flex max-h-full w-full max-w-5xl flex-col overflow-hidden rounded-xl border bg-background shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5 text-sm text-soft-foreground">
          <span>
            <span className="font-semibold text-foreground">
              {t("row_count", { count: body.length })}
            </span>
            {" · "}
            {t("column_count", { count: allColumns })}
          </span>
          <span className="text-xs">
            {[
              truncated && t("csv_preview_cut", { count: MAX_ROWS }),
              allColumns > MAX_COLUMNS &&
                t("csv_preview_columns_cut", { count: MAX_COLUMNS }),
            ]
              .filter(Boolean)
              .join(" ") || t("csv_preview_note")}
          </span>
        </div>
        <div data-viewer-scroll className="overflow-auto">
          <table className="w-full border-separate border-spacing-0 text-sm tabular-nums">
            <thead>
              <tr>
                {Array.from({ length: columnCount }, (_, column) => (
                  <th
                    key={column}
                    scope="col"
                    className={cn(
                      "sticky top-0 border-b bg-soft-background px-4 py-2 font-semibold whitespace-nowrap",
                      numeric[column] ? "text-right" : "text-left",
                    )}
                  >
                    {header[column]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shownRows.map((row, index) => (
                <tr key={index} className="hover:bg-soft-background">
                  {Array.from({ length: columnCount }, (_, column) => (
                    <td
                      key={column}
                      className={cn(
                        "border-b border-soft-border px-4 py-1.5 whitespace-nowrap",
                        numeric[column] && "text-right font-mono text-[13px]",
                      )}
                    >
                      {row[column]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
