import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from "@tanstack/react-router";
import i18next from "i18next";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";

import {
  AllergyQuestion,
  validateAllergyQuestion,
} from "@/components/Questionnaire/QuestionTypes/AllergyQuestion";

import { setRouter } from "@/lib/router/routerRef";

import {
  AllergyIntolerance,
  AllergyIntoleranceRequest,
} from "@/types/emr/allergyIntolerance/allergyIntolerance";
import { QuestionValidationError } from "@/types/questionnaire/batch";
import { QuestionnaireResponse } from "@/types/questionnaire/form";

import "@/style/index.css";
import en from "../../../public/locale/en.json";

await i18next.init({
  lng: "en-IN",
  fallbackLng: "en",
  resources: { en: { translation: en } },
});

// The value-set search reads the URL through the app router.
setRouter(
  createRouter({
    routeTree: createRootRoute(),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  }),
);

const saved = (
  id: string,
  display: string,
  category: AllergyIntolerance["category"],
): AllergyIntolerance =>
  ({
    id,
    code: {
      code: display.toLowerCase(),
      display,
      system: "http://snomed.info/sct",
    },
    clinical_status: "active",
    verification_status: "confirmed",
    category,
    criticality: "high",
    last_occurrence: "2026-12-01",
    note: "",
    encounter: "e1",
  }) as AllergyIntolerance;

/**
 * The allergy question with two saved allergies (Peanut, food; Latex,
 * environment). With `empty`, the patient has none. The current answer is
 * mirrored into `#answer` so tests can check what would be submitted.
 * "Validate" runs the submit validation. An empty question opens its add
 * search, as the only question of a form being filled.
 */
function Fixture() {
  const [response, setResponse] = useState<QuestionnaireResponse>({
    question_id: "q1",
    structured_type: "allergy_intolerance",
    link_id: "1",
    values: [],
  });
  const [errors, setErrors] = useState<QuestionValidationError[]>([]);
  const value = (response.values[0]?.value ??
    []) as AllergyIntoleranceRequest[];
  return (
    <main className="p-4">
      <AllergyQuestion
        patientId="p1"
        encounterId="e1"
        questionnaireResponse={response}
        updateQuestionnaireResponseCB={(values) =>
          setResponse((current) => ({ ...current, values }))
        }
        errors={errors}
        autoOpenAdd
      />
      <button
        type="button"
        className="mt-4 rounded border px-2"
        onClick={() => setErrors(validateAllergyQuestion(value, "q1"))}
      >
        Validate
      </button>
      <pre id="answer" hidden>
        {JSON.stringify(value)}
      </pre>
    </main>
  );
}

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: Infinity, retry: false } },
});
const empty = new URLSearchParams(location.search).has("empty");
queryClient.setQueryData(["allergies", "p1"], {
  count: empty ? 0 : 2,
  results: empty
    ? []
    : [saved("a1", "Peanut", "food"), saved("a2", "Latex", "environment")],
});

createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={queryClient}>
    <I18nextProvider i18n={i18next}>
      <Fixture />
    </I18nextProvider>
  </QueryClientProvider>,
);
