import { format } from "date-fns";
import i18next from "i18next";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";

import { DatePickerSingle } from "@/components/ui/date-picker-single";

import { OnsetDateField } from "@/components/Questionnaire/QuestionTypes/diagnosis/OnsetDateField";

import "@/style/index.css";
import en from "../../../public/locale/en.json";

await i18next.init({
  lng: "en-IN",
  fallbackLng: "en",
  resources: { en: { translation: en } },
});

/** The Onset field as the diagnosis table mounts it, or, with `generic`, a
 *  clearable picker with no bounds. */
function Fixture() {
  const params = new URLSearchParams(location.search);
  const [onset, setOnset] = useState<Date | undefined>(
    params.has("value") ? new Date(2026, 10, 20) : undefined,
  );
  const [count, setCount] = useState(0);
  return (
    <main className="flex w-64 flex-col gap-1 p-2">
      <span id="onset-label">Onset</span>
      {params.has("generic") ? (
        <DatePickerSingle
          value={onset}
          aria-labelledby="onset-label"
          onChange={(date) => {
            setOnset(date);
            setCount((previous) => previous + 1);
          }}
        />
      ) : (
        <OnsetDateField
          value={onset}
          labelId="onset-label"
          onChange={(date) => {
            setOnset(date);
            setCount((previous) => previous + 1);
          }}
        />
      )}
      <output aria-label="Saved onset">
        {JSON.stringify({
          onset: onset && format(onset, "yyyy-MM-dd"),
          count,
        })}
      </output>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <I18nextProvider i18n={i18next}>
    <Fixture />
  </I18nextProvider>,
);
