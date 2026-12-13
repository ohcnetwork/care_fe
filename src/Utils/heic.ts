export const HEIC_EXTENSIONS = [
  "heic",
  "heif",
  "heics",
  "heifs",
  "hif",
] as const;

const HEIC_MIME_TYPES = new Set([
  "image/heic",
  "image/heif",
  "image/heic-sequence",
  "image/heif-sequence",
  "image/x-heic",
  "image/x-heif",
]);

const KNOWN_IMAGE_EXTENSIONS = new Set<string>([
  "jpg",
  "jpeg",
  "png",
  "gif",
  "svg",
  "bmp",
  "webp",
  "jfif",
  "tiff",
  "tif",
  "avif",
  ...HEIC_EXTENSIONS,
]);

const HEIC_BRANDS = new Set([
  "heic",
  "heix",
  "hevc",
  "hevx",
  "heim",
  "heis",
  "hevm",
  "hevs",
]);

const HEIF_CONTAINER_BRANDS = new Set(["mif1", "msf1"]);
const AVIF_BRANDS = new Set(["avif", "avis"]);

function normalizeMimeType(mimeType: string): string {
  return mimeType.split(";")[0].trim().toLowerCase();
}

function readAscii4(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(
    bytes[offset],
    bytes[offset + 1],
    bytes[offset + 2],
    bytes[offset + 3],
  );
}

/**
 * Extracts the lowercase file extension without a leading dot.
 */
export function getFileExtension(fileName: string): string {
  const trimmed = fileName.trim();
  const lastDot = trimmed.lastIndexOf(".");
  if (lastDot <= 0 || lastDot === trimmed.length - 1) {
    return "";
  }
  return trimmed.slice(lastDot + 1).toLowerCase();
}

/**
 * Checks if a file's MIME type or filename extension indicates HEIC/HEIF.
 */
export function isHeicExtensionOrMime(
  file: Pick<File, "name" | "type">,
): boolean {
  const mime = normalizeMimeType(file.type);
  if (HEIC_MIME_TYPES.has(mime)) {
    return true;
  }
  const ext = getFileExtension(file.name);
  return (HEIC_EXTENSIONS as readonly string[]).includes(ext);
}

/**
 * Checks whether a file is an image using either MIME type or filename extension.
 * Extension fallback is needed on platforms where browsers report empty MIME
 * types for formats like HEIC/HEIF.
 */
export function isImageFile(file?: Pick<File, "name" | "type">): boolean {
  if (!file) {
    return false;
  }
  if (normalizeMimeType(file.type).startsWith("image/")) {
    return true;
  }
  return KNOWN_IMAGE_EXTENSIONS.has(getFileExtension(file.name));
}

/**
 * Inspects the ISOBMFF `ftyp` header bytes to detect HEIC/HEIF files even if
 * the MIME type is missing or the extension was renamed.
 */
export async function hasHeicSignature(blob: Blob): Promise<boolean> {
  if (blob.size < 12) {
    return false;
  }

  const buffer = await blob.slice(0, 64).arrayBuffer();
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 12 || readAscii4(bytes, 4) !== "ftyp") {
    return false;
  }

  const boxSize = new DataView(buffer).getUint32(0, false);
  const boxEnd = boxSize >= 12 ? Math.min(boxSize, bytes.length) : bytes.length;
  const majorBrand = readAscii4(bytes, 8);

  if (AVIF_BRANDS.has(majorBrand)) {
    return false;
  }

  const compatibleBrands: string[] = [];
  for (let offset = 16; offset + 4 <= boxEnd; offset += 4) {
    compatibleBrands.push(readAscii4(bytes, offset));
  }

  if (
    HEIC_BRANDS.has(majorBrand) ||
    compatibleBrands.some((brand) => HEIC_BRANDS.has(brand))
  ) {
    return true;
  }

  if (HEIF_CONTAINER_BRANDS.has(majorBrand)) {
    return !compatibleBrands.some((brand) => AVIF_BRANDS.has(brand));
  }

  return false;
}

/**
 * Synchronously checks whether a file needs HEIC conversion or signature inspection.
 */
export function mayBeHeicFile(file: Pick<File, "name" | "type">): boolean {
  if (isHeicExtensionOrMime(file)) {
    return true;
  }

  const mime = normalizeMimeType(file.type);
  return mime === "" || mime.startsWith("image/");
}

/**
 * Determines whether a file is HEIC/HEIF via MIME, extension, or file signature.
 */
export async function isHeicFile(file: File): Promise<boolean> {
  if (isHeicExtensionOrMime(file)) {
    return true;
  }

  return mayBeHeicFile(file) ? hasHeicSignature(file) : false;
}

/**
 * Computes the `.jpg` filename corresponding to a converted HEIC/HEIF file.
 */
export function getConvertedJpegFileName(originalName: string): string {
  const trimmed = originalName.trim() || "image";
  const ext = getFileExtension(trimmed);

  if ((HEIC_EXTENSIONS as readonly string[]).includes(ext)) {
    return `${trimmed.slice(0, -(ext.length + 1))}.jpg`;
  }
  if (ext === "jpg" || ext === "jpeg") {
    return trimmed;
  }
  return ext ? `${trimmed.slice(0, -(ext.length + 1))}.jpg` : `${trimmed}.jpg`;
}

async function convertImageViaCanvas(
  blob: Blob,
  quality: number,
): Promise<Blob> {
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Could not get canvas context");
    }
    ctx.drawImage(bitmap, 0, 0);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (converted) => {
          if (converted) {
            resolve(converted);
          } else {
            reject(new Error("Could not encode converted image"));
          }
        },
        "image/jpeg",
        quality,
      );
    });
  } finally {
    bitmap.close();
  }
}

/**
 * Converts a HEIC/HEIF blob into a standard JPEG `File` that all browsers can
 * preview and that the backend accepts.
 */
export async function convertHeicBlobToJpeg(
  blob: Blob,
  fileName: string,
  options?: { quality?: number; lastModified?: number },
): Promise<File> {
  const quality = options?.quality ?? 0.85;
  const isMagicHeic = await hasHeicSignature(blob);
  let jpegBlob: Blob;

  if (isMagicHeic) {
    const { heicTo } = await import("heic-to/csp");
    jpegBlob = await heicTo({
      blob,
      type: "image/jpeg",
      quality,
    });
  } else {
    try {
      // Handle standard images misnamed with a `.heic` extension without
      // downloading the HEIC decoder bundle.
      jpegBlob = await convertImageViaCanvas(blob, quality);
    } catch {
      const { heicTo } = await import("heic-to/csp");
      jpegBlob = await heicTo({
        blob,
        type: "image/jpeg",
        quality,
      });
    }
  }

  return new File([jpegBlob], getConvertedJpegFileName(fileName), {
    type: "image/jpeg",
    lastModified: options?.lastModified ?? Date.now(),
  });
}
