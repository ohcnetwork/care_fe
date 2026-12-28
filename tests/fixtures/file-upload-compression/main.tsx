import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import i18next from "i18next";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";

import useFileUpload from "@/hooks/useFileUpload";

import { FileType } from "@/types/files/file";

import en from "../../../public/locale/en.json";

await i18next.init({
  lng: "en",
  resources: { en: { translation: en } },
});

/** The files as the picker gave them, before compression replaced them. */
const picked = new WeakSet<Blob>();

/** A selected file: its name, its decoded size and whether it is compressed. */
function SelectedFile({ file }: { file: File }) {
  const [decoded, setDecoded] = useState<{ file: File; size: string }>();
  useEffect(() => {
    let current = true;
    createImageBitmap(file).then((bitmap) => {
      if (current) {
        setDecoded({ file, size: `${bitmap.width}×${bitmap.height}` });
      }
      bitmap.close();
    });
    return () => {
      current = false;
    };
  }, [file]);
  // Only the size of this file: a replaced file must not show the old one's.
  const size = decoded?.file === file ? decoded.size : "decoding";
  const state = picked.has(file) ? "original" : "compressed";
  return <li>{`${file.name} · ${size} · ${state}`}</li>;
}

/** The upload hook with image compression on, and the files it holds. */
function Fixture() {
  const { Input, files } = useFileUpload({
    type: FileType.PATIENT,
    multiple: true,
    compress: true,
  });
  return (
    <main>
      <Input
        onChangeCapture={(event) => {
          for (const file of event.currentTarget.files ?? []) picked.add(file);
        }}
      />
      <ul aria-label="Selected files">
        {files.map((file, index) => (
          <SelectedFile key={index} file={file} />
        ))}
      </ul>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={new QueryClient()}>
    <I18nextProvider i18n={i18next}>
      <Fixture />
    </I18nextProvider>
  </QueryClientProvider>,
);
