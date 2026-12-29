import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import i18next from "i18next";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";

import { ReportConclusion } from "@/components/Common/ReportConclusion";
import type { ReportImages } from "@/components/Common/reportImageContext";
import { reportImageQuery } from "@/components/Common/reportImageQuery";
import { RichTextEditor } from "@/components/Common/RichTextEditor";
import { FileCategory, FileType } from "@/types/files/file";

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

const params = new URLSearchParams(location.search);
const assistant = {
  id: "fixture",
  provider: "Local",
  async draft(text: string, signal: AbortSignal) {
    const response = await fetch("/__rich-text-test/enhance", {
      method: "POST",
      body: text,
      signal,
    });
    if (!response.ok) throw new Error("Request failed");
    return response.text();
  },
};
const client = new QueryClient();
const reportId = "test-report";
const id = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
const name = "Frontal view";
client.setQueryData(
  reportImageQuery(reportId, id).queryKey,
  "data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=",
);

// Keep the context stable while toggling read-only mode. The same request
// remains pending until the editor is allowed to insert it.
const reportImages: ReportImages = {
  reportId,
  files: [
    {
      id,
      name,
      file_type: FileType.DIAGNOSTIC_REPORT,
      file_category: FileCategory.XRAY,
      associating_id: reportId,
      extension: "gif",
      mime_type: "image/gif",
      archived_by: null,
      archived_datetime: "",
      created_date: "",
      uploaded_by: {
        id: "clinician",
        first_name: "Test",
        last_name: "Clinician",
        username: "clinician",
        phone_number: "",
        last_login: "",
        profile_picture_url: "",
        gender: "female",
        mfa_enabled: false,
        deleted: false,
        communication: [],
        qualification: [],
      },
      upload_completed: true,
    },
  ],
  incoming: params.has("pending") ? { reportId, id, caption: name } : undefined,
};

/** care_fe's note editor. `?sample` starts filled, `?md=` with the given
 *  markdown, and `?disabled` disables it. */
function Fixture() {
  const [disabled, setDisabled] = useState(params.has("disabled"));
  const [report, setReport] = useState(params.has("report"));
  const [images, setImages] = useState<ReportImages>({
    ...reportImages,
    acknowledge: () => setImages({ ...reportImages, incoming: undefined }),
  });
  const [value, setValue] = useState(
    params.get("md") ?? (params.has("sample") ? SAMPLE_MARKDOWN : ""),
  );
  const [changes, setChanges] = useState(0);
  if (params.has("preview")) {
    return <ReportConclusion reportId={reportId} content={value} />;
  }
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
        disabled={disabled}
        reportImages={report ? images : undefined}
        reportAssistant={
          report && params.has("enhance") ? assistant : undefined
        }
      />
      {params.has("late") && (
        <button type="button" onClick={() => setReport(true)}>
          Enable report images
        </button>
      )}
      {report && (
        <button type="button" onClick={() => setDisabled(!disabled)}>
          {disabled ? "Enable editing" : "Disable editing"}
        </button>
      )}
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
    <QueryClientProvider client={client}>
      <Fixture />
    </QueryClientProvider>
  </I18nextProvider>,
);
