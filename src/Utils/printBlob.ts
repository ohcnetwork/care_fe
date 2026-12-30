// PDF, image and compiler format detection need at most the first KiB. Keep
// the rest of the file in browser-managed storage for printing.
export async function readPrintSource(response: Response) {
  const source = await response.blob();
  const header = new Uint8Array(await source.slice(0, 1024).arrayBuffer());
  return { source, header };
}

// Ignore the storage Content-Type. Like pdf.js, accept a PDF header within
// the first 1024 bytes. Callers must reject or sandbox non-PDF documents.
export async function readPrintBlob(response: Response) {
  const { source, header } = await readPrintSource(response);
  const isPdf = new TextDecoder("latin1").decode(header).includes("%PDF-");
  // Retag the original bytes without copying the whole document into JS.
  const blob = source.slice(
    0,
    source.size,
    isPdf ? "application/pdf" : "text/html;charset=utf-8",
  );
  return { blob, isPdf };
}
