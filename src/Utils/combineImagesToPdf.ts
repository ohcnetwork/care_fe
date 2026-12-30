export async function combineImagesToPdf(
  files: File[],
  onProgress: (percent: number) => void,
): Promise<File> {
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF();
  const margin = 10;
  const maxWidth = pdf.internal.pageSize.getWidth() - 2 * margin;
  const maxHeight = pdf.internal.pageSize.getHeight() - 2 * margin;

  for (const [index, file] of files.entries()) {
    const imgData = new Uint8Array(await file.arrayBuffer());
    const { width, height, fileType } = pdf.getImageProperties(imgData);
    const scale = Math.min(maxWidth / width, maxHeight / height);
    pdf.addImage(
      imgData,
      fileType,
      margin,
      margin,
      width * scale,
      height * scale,
    );
    if (index < files.length - 1) pdf.addPage();
    onProgress(Math.round(((index + 1) / files.length) * 100));
  }
  return new File([pdf.output("blob")], "combined.pdf", {
    type: "application/pdf",
  });
}
