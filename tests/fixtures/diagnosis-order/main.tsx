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

import { DiagnosisQuestion } from "@/components/Questionnaire/QuestionTypes/DiagnosisQuestion";
import { SymptomQuestion } from "@/components/Questionnaire/QuestionTypes/SymptomQuestion";

import { setRouter } from "@/lib/router/routerRef";

import { AuthContextType, AuthUserContext } from "@/hooks/useAuthUser";

import { Diagnosis, DiagnosisRequest } from "@/types/emr/diagnosis/diagnosis";
import { QuestionnaireResponse } from "@/types/questionnaire/form";
import { Question } from "@/types/questionnaire/question";
import { UserReadMinimal } from "@/types/user/user";

import "@/style/index.css";
import en from "../../../public/locale/en.json";

await i18next.init({
  lng: "en-IN",
  fallbackLng: "en",
  resources: { en: { translation: en } },
});

// The table reads the URL through the app router.
setRouter(
  createRouter({
    routeTree: createRootRoute(),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  }),
);

const user = {
  id: "u1",
  username: "doctor",
  first_name: "Asha",
  last_name: "Rao",
} as UserReadMinimal;

const code = (display: string) => ({
  code: display.toLowerCase(),
  display,
  system: "http://snomed.info/sct",
});

const saved = (id: string, display: string, onset: string): Diagnosis =>
  ({
    id,
    code: code(display),
    body_site: null,
    clinical_status: "active",
    verification_status: "confirmed",
    severity: "moderate",
    category: "encounter_diagnosis",
    onset: { onset_datetime: `${onset}T00:00:00Z` },
    encounter: "e1",
    created_by: user,
    updated_by: user,
    created_date: "2026-12-10T10:00:00Z",
  }) as Diagnosis;

const unsaved = (display: string, onset: string): DiagnosisRequest => ({
  code: code(display),
  body_site: null,
  clinical_status: "active",
  verification_status: "confirmed",
  severity: "moderate",
  category: "encounter_diagnosis",
  onset: { onset_datetime: onset },
  encounter: "e1",
  dirty: true,
});

/**
 * The diagnosis question, its saved diagnoses served from the query cache
 * newest onset first. With `draft`, it starts instead with two diagnoses
 * being added (Asthma since 1 Dec, then Migraine since 5 Dec); with
 * `symptom`, the symptom question with those two being added.
 */
function Fixture() {
  const params = new URLSearchParams(location.search);
  const symptom = params.has("symptom");
  const draft = symptom || params.has("draft");
  const ConditionQuestion = symptom ? SymptomQuestion : DiagnosisQuestion;
  const [response, setResponse] = useState<QuestionnaireResponse>({
    question_id: "q1",
    structured_type: symptom ? "symptom" : "diagnosis",
    link_id: "1",
    values: draft
      ? [
          {
            type: symptom ? "symptom" : "diagnosis",
            value: [
              unsaved("Asthma", "2026-12-01"),
              unsaved("Migraine", "2026-12-05"),
            ],
          },
        ]
      : [],
  });
  return (
    <main className="p-4">
      <ConditionQuestion
        patientId="p1"
        encounterId="e1"
        questionnaireResponse={response}
        updateQuestionnaireResponseCB={(values) =>
          setResponse((current) => ({ ...current, values }))
        }
        question={{ id: "q1", link_id: "1", type: "structured" } as Question}
      />
    </main>
  );
}

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: Infinity, retry: false } },
});
queryClient.setQueryData(["diagnoses", "p1", "e1"], {
  count: 2,
  results: [
    saved("d1", "Hypertension", "2026-12-10"),
    saved("d2", "Diabetes", "2026-12-01"),
  ],
});

/** The table reads the signed-in user. */
const auth = { user } as unknown as AuthContextType;

createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={queryClient}>
    <AuthUserContext.Provider value={auth}>
      <I18nextProvider i18n={i18next}>
        <Fixture />
      </I18nextProvider>
    </AuthUserContext.Provider>
  </QueryClientProvider>,
);
