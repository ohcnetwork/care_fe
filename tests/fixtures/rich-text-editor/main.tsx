import i18next from "i18next";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";

import { RichTextEditor } from "@/components/ui/rich-text-editor";

import "@/style/index.css";
import en from "../../../public/locale/en.json";

await i18next.init({
  lng: "en",
  resources: { en: { translation: en } },
});

const SAMPLE_HTML =
  "<h3>Instructions</h3><p>Take <strong>one capsule</strong> after food.</p>";

const SAMPLE_MARKDOWN = `### Instructions

Take **one capsule** after food.

- Complete the course.
- ==Stop if a rash appears.==

- [x] Counsel patient
- [ ] Recheck on day 3`;

/** One editor. `?format=markdown` uses markdown, `?sample` starts filled,
 *  `?disabled` disables it, `?invalid` marks it invalid. */
function Fixture() {
  const params = new URLSearchParams(location.search);
  const markdown = params.get("format") === "markdown";
  const [value, setValue] = useState(
    params.has("sample") ? (markdown ? SAMPLE_MARKDOWN : SAMPLE_HTML) : "",
  );
  const [changes, setChanges] = useState(0);
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-4 p-4">
      <RichTextEditor
        label="Note"
        placeholder="Add any notes for this prescription…"
        format={markdown ? "markdown" : "html"}
        value={value}
        onChange={(next) => {
          setValue(next);
          setChanges((count) => count + 1);
        }}
        disabled={params.has("disabled")}
        aria-invalid={params.has("invalid")}
      />
      <button
        type="button"
        onClick={() => setValue("<p>Replaced from outside</p>")}
      >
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
