import { normalizeExtension } from "@/components/Files/FileViewer/fileKind";
import { ViewerFile } from "@/components/Files/FileViewer/types";

/** The name with its extension, as it was uploaded. */
export function getFullFileName(file: Pick<ViewerFile, "name" | "extension">) {
  const extension = normalizeExtension(file.extension);
  return extension ? `${file.name}.${extension}` : file.name;
}

/** Saves the file at `url` under `fileName`. Throws if it can't be fetched. */
export async function downloadFromUrl(url: string, fileName: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(response.statusText);
  const blobUrl = URL.createObjectURL(await response.blob());
  const anchor = document.createElement("a");
  anchor.href = blobUrl;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(blobUrl);
}

/**
 * Prints the PDF at `url`. Never trusts the storage Content-Type: only real
 * PDFs are printed, from an inert application/pdf blob. Like pdf.js, accepts
 * the header in the first 1024 bytes. Throws when it can't print.
 */
export async function printPdfFromUrl(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(response.statusText);
  const bytes = await response.arrayBuffer();
  const header = new TextDecoder("latin1").decode(bytes.slice(0, 1024));
  if (!header.includes("%PDF-")) throw new Error("Not a PDF");
  const blobUrl = URL.createObjectURL(
    new Blob([bytes], { type: "application/pdf" }),
  );
  const iframe = document.createElement("iframe");
  iframe.style.display = "none";
  iframe.src = blobUrl;
  await new Promise<void>((resolve, reject) => {
    iframe.onload = () => {
      try {
        iframe.contentWindow?.print();
        resolve();
      } catch (error) {
        reject(error);
      }
      setTimeout(() => {
        iframe.remove();
        URL.revokeObjectURL(blobUrl);
      }, 10000);
    };
    document.body.appendChild(iframe);
  });
}
