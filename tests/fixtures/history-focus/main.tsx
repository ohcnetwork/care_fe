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

import { HistoricalRecordSelector } from "@/components/HistoricalRecordSelector";
import { MedicationRequestDesktop } from "@/components/Questionnaire/QuestionTypes/medication-request-desktop/MedicationRequestDesktop";

import { setRouter } from "@/lib/router/routerRef";

import { AuthContextType, AuthUserContext } from "@/hooks/useAuthUser";

import {
  MedicationRequestCreate,
  parseMedicationStringToRequest,
} from "@/types/emr/medicationRequest/medicationRequest";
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

const medicine = (display: string): MedicationRequestCreate => ({
  ...parseMedicationStringToRequest(user, {
    code: display,
    display,
    system: "http://snomed.info/sct",
  }),
  authored_on: new Date().toISOString(),
  requester: user,
});

interface PastRecord {
  id: string;
  created_date: string;
  name: string;
}

const PAST: PastRecord[] = [
  { id: "a", created_date: "2026-12-01T10:00:00Z", name: "Paracetamol" },
  { id: "b", created_date: "2026-12-01T10:00:00Z", name: "Amoxicillin" },
];

/**
 * The desktop medication table with History beside it, wired as the
 * medication question wires them: copies are appended, then the latest one
 * is handed to the table as `focusRow`, cleared once the table takes it.
 * `?nofocus` leaves the hand-off out. "Hide table" and "Show table" take
 * the table away and back, as a phone width and back does.
 */
function Fixture() {
  const handOff = !new URLSearchParams(location.search).has("nofocus");
  const [medications, setMedications] = useState([medicine("Cetirizine")]);
  const [focusRow, setFocusRow] = useState<{ index: number } | null>(null);
  const [tableShown, setTableShown] = useState(true);
  const append = (entry: MedicationRequestCreate) => {
    setMedications((current) => [...current, entry]);
    return medications.length;
  };

  return (
    <main className="flex flex-col gap-2 p-4">
      <HistoricalRecordSelector<PastRecord>
        title="Medication history"
        buttonLabel="Medication history"
        structuredTypes={[
          {
            type: "Past prescriptions",
            queryKey: ["past"],
            displayFields: [{ key: "name", label: "Medicine" }],
            queryFn: async () => ({
              count: PAST.length,
              results: PAST,
              next: null,
              previous: null,
            }),
          },
        ]}
        onAddSelected={(selected) => {
          if (!selected.length) return;
          setMedications([
            ...medications,
            ...selected.map((record) => medicine(record.name)),
          ]);
          if (handOff) {
            setFocusRow({ index: medications.length + selected.length - 1 });
          }
        }}
      />
      <button type="button" onClick={() => setTableShown((shown) => !shown)}>
        {tableShown ? "Hide table" : "Show table"}
      </button>
      {tableShown && (
        <MedicationRequestDesktop
          medications={medications}
          questionId="question"
          canAdd
          addPlaceholder="Add medication"
          focusRow={focusRow}
          onFocusRowDone={() => setFocusRow(null)}
          onAddProduct={() => append(medicine("Product"))}
          onAddCode={(code) => append(medicine(code.display ?? ""))}
          onUpdate={(index, updates) =>
            setMedications((current) =>
              current.map((entry, i) =>
                i === index ? { ...entry, ...updates } : entry,
              ),
            )
          }
          onRemove={() => {}}
          onCopyRequesterToAll={() => {}}
        />
      )}
    </main>
  );
}

/** RecordItem and the requester picker read the signed-in user. */
const auth = { user } as unknown as AuthContextType;

createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={new QueryClient()}>
    <AuthUserContext.Provider value={auth}>
      <I18nextProvider i18n={i18next}>
        <Fixture />
      </I18nextProvider>
    </AuthUserContext.Provider>
  </QueryClientProvider>,
);
