import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

import {
  getConvertedJpegFileName,
  getFileExtension,
  hasHeicSignature,
  isHeicExtensionOrMime,
  isHeicFile,
  isImageFile,
  mayBeHeicFile,
} from "./heic";

function makeFtypBlob(majorBrand: string, compatibleBrands: string[] = []) {
  const brands = [majorBrand, ...compatibleBrands];
  const boxSize = 12 + brands.length * 4;
  const bytes = new Uint8Array(boxSize);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, boxSize, false);
  bytes.set(Buffer.from("ftyp", "ascii"), 4);
  bytes.set(Buffer.from(majorBrand, "ascii"), 8);
  compatibleBrands.forEach((brand, index) => {
    bytes.set(Buffer.from(brand, "ascii"), 16 + index * 4);
  });
  return new Blob([bytes]);
}

test("getFileExtension extracts lowercase extensions safely", () => {
  assert.equal(getFileExtension("IMG_7143.heic"), "heic");
  assert.equal(getFileExtension("IMG_8739.HEIF"), "heif");
  assert.equal(getFileExtension("archive.photo.jpeg"), "jpeg");
  assert.equal(getFileExtension("no-extension"), "");
  assert.equal(getFileExtension(".heic"), "");
  assert.equal(getFileExtension("trailing."), "");
});

test("isHeicExtensionOrMime detects HEIC/HEIF by MIME type or extension", () => {
  assert.equal(
    isHeicExtensionOrMime({ name: "photo.dat", type: "image/heic" }),
    true,
  );
  assert.equal(
    isHeicExtensionOrMime({ name: "photo.dat", type: "image/heif" }),
    true,
  );
  assert.equal(
    isHeicExtensionOrMime({
      name: "burst.bin",
      type: "image/heic-sequence; charset=binary",
    }),
    true,
  );
  assert.equal(
    isHeicExtensionOrMime({ name: "IMG_7143.HEIC", type: "" }),
    true,
  );
  assert.equal(
    isHeicExtensionOrMime({ name: "IMG_7143.heif", type: "" }),
    true,
  );
  assert.equal(isHeicExtensionOrMime({ name: "IMG_7143.hif", type: "" }), true);
  assert.equal(
    isHeicExtensionOrMime({ name: "avatar.jpg", type: "image/jpeg" }),
    false,
  );
  assert.equal(
    isHeicExtensionOrMime({ name: "sample.png", type: "image/png" }),
    false,
  );
});

test("isImageFile handles image MIME types and empty-MIME image extensions", () => {
  assert.equal(isImageFile({ name: "photo", type: "image/jpeg" }), true);
  assert.equal(isImageFile({ name: "IMG_7143.heic", type: "" }), true);
  assert.equal(isImageFile({ name: "IMG_7143.HEIF", type: "" }), true);
  assert.equal(isImageFile({ name: "avatar.jpg", type: "" }), true);
  assert.equal(
    isImageFile({
      name: "sample_file.xlsx",
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
    false,
  );
  assert.equal(isImageFile(undefined), false);
});

test("getConvertedJpegFileName normalizes HEIC/HEIF extensions to .jpg", () => {
  assert.equal(getConvertedJpegFileName("IMG_7143.heic"), "IMG_7143.jpg");
  assert.equal(getConvertedJpegFileName("IMG_8739.HEIC"), "IMG_8739.jpg");
  assert.equal(getConvertedJpegFileName("my.photo.heif"), "my.photo.jpg");
  assert.equal(getConvertedJpegFileName("photo.hif"), "photo.jpg");
  assert.equal(getConvertedJpegFileName("already.jpg"), "already.jpg");
  assert.equal(getConvertedJpegFileName("already.jpeg"), "already.jpeg");
  assert.equal(getConvertedJpegFileName("untitled"), "untitled.jpg");
});

test("hasHeicSignature detects real HEIC files and ignores non-HEIC formats", async () => {
  const fixtureBytes = readFileSync(
    path.resolve("tests/fixtures/images/sample_heic.heic"),
  );
  const avatarBytes = readFileSync(
    path.resolve("tests/fixtures/images/avatar.jpg"),
  );
  const pngBytes = readFileSync(
    path.resolve("tests/fixtures/images/sample_img1.png"),
  );

  assert.equal(await hasHeicSignature(new Blob([fixtureBytes])), true);
  assert.equal(await hasHeicSignature(new Blob([avatarBytes])), false);
  assert.equal(await hasHeicSignature(new Blob([pngBytes])), false);

  assert.equal(await hasHeicSignature(makeFtypBlob("mif1", ["heic"])), true);
  assert.equal(await hasHeicSignature(makeFtypBlob("avif", ["mif1"])), false);
  assert.equal(await hasHeicSignature(makeFtypBlob("mif1", ["avif"])), false);
  assert.equal(await hasHeicSignature(new Blob(["short"])), false);
});

test("isHeicFile and mayBeHeicFile detect renamed HEIC files including empty-MIME inputs", async () => {
  const fixtureBytes = readFileSync(
    path.resolve("tests/fixtures/images/sample_heic.heic"),
  );
  const renamedHeic = new File([fixtureBytes], "misnamed.jpg", {
    type: "image/jpeg",
  });
  const renamedEmptyMimeHeic = new File([fixtureBytes], "photo.jpg", {
    type: "",
  });
  const regularJpg = new File(
    [readFileSync(path.resolve("tests/fixtures/images/avatar.jpg"))],
    "avatar.jpg",
    { type: "image/jpeg" },
  );
  const regularEmptyMimeJpg = new File(
    [readFileSync(path.resolve("tests/fixtures/images/avatar.jpg"))],
    "avatar.jpg",
    { type: "" },
  );
  const typedPdf = new File([Buffer.from("%PDF-1.4\n")], "document.pdf", {
    type: "application/pdf",
  });

  assert.equal(mayBeHeicFile(renamedEmptyMimeHeic), true);
  assert.equal(mayBeHeicFile(typedPdf), false);

  assert.equal(await isHeicFile(renamedHeic), true);
  assert.equal(await isHeicFile(renamedEmptyMimeHeic), true);
  assert.equal(await isHeicFile(regularJpg), false);
  assert.equal(await isHeicFile(regularEmptyMimeJpg), false);
  assert.equal(await isHeicFile(typedPdf), false);
});
