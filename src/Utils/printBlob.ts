// Ignore the storage Content-Type. Like pdf.js, accept a PDF header within
// the first 1024 bytes. Callers must reject or sandbox non-PDF documents.
export async function readPrintBlob(response: Response) {
  const source = await response.blob();
  const header = await source.slice(0, 1024).arrayBuffer();
  const isPdf = new TextDecoder("latin1").decode(header).includes("%PDF-");
  // Retag the original bytes without copying the whole document into JS.
  const blob = source.slice(
    0,
    source.size,
    isPdf ? "application/pdf" : "text/html;charset=utf-8",
  );
  return { blob, isPdf };
}
