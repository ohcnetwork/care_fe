import i18next from "i18next";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";

import { RichTextEditor } from "@/components/Common/RichTextEditor";

import "@/style/index.css";
import en from "../../../public/locale/en.json";

await i18next.init({
  lng: "en",
  resources: { en: { translation: en } },
});

const SAMPLE_MARKDOWN = `### Instructions

Take **one capsule** after food.

- Complete the course.
- ==Stop if a rash appears.==

- [x] Counsel patient
- [ ] Recheck on day 3`;

/** care_fe's note editor. `?sample` starts filled, `?md=` with the given
 *  markdown, and `?disabled` disables it. */
function Fixture() {
  const params = new URLSearchParams(location.search);
  const [value, setValue] = useState(
    params.get("md") ?? (params.has("sample") ? SAMPLE_MARKDOWN : ""),
  );
  const [changes, setChanges] = useState(0);
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-4 p-4">
      <RichTextEditor
        label="Note"
        placeholder="Add any notes for this prescription…"
        value={value}
        onChange={(next) => {
          setValue(next);
          setChanges((count) => count + 1);
        }}
        disabled={params.has("disabled")}
      />
      <button type="button" onClick={() => setValue("Replaced from outside")}>
        Replace value
      </button>
      <output aria-label="Value">{value}</output>
      <output aria-label="Changes">{changes}</output>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <I18nextProvider i18n={i18next}>
    <Fixture />
  </I18nextProvider>,
);
