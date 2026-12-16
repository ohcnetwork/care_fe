import { useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import type { ObservationDefinitionRead } from "@/types/emr/observationDefinition/observationDefinition";
import type { ObservationsByDefinition } from "./diagnosticReportFormTypes";

interface ResultDraft {
  base: string;
  observations: ObservationsByDefinition | null;
  addedDefinitions: ObservationDefinitionRead[];
}
type ResultDrafts = Record<string, ResultDraft | undefined>;
type UpdateResults = (current?: ResultDraft) => ResultDraft | undefined;

interface Draft {
  text: string;
  source: "results" | "review" | "workspace";
  base: string;
}
type Drafts = Record<string, Draft | undefined>;

// Results, Review and the report workspace edit the same report on one order.
// Keep one transient value per report, including its inline figure references.
const DraftContext = createContext<{
  drafts: Drafts;
  results: ResultDrafts;
  editResults: (id: string, update: UpdateResults) => void;
  clearMatchingText: (id: string, text: string) => void;
  saved: (id: string, text: string, modified: string) => void;
  write: (id: string, value?: Draft) => void;
} | null>(null);

export function ReportConclusionDrafts({ children }: { children: ReactNode }) {
  const [drafts, setDrafts] = useState<Drafts>({});
  const [results, setResults] = useState<ResultDrafts>({});
  const value = useMemo(() => {
    function editResults(id: string, update: UpdateResults) {
      setResults((previous) => ({ ...previous, [id]: update(previous[id]) }));
    }
    function write(id: string, value?: Draft) {
      // A refetch or an edit in a different pane cannot advance the revision.
      // Only a successful write of our own can do that.
      setDrafts((current) => ({
        ...current,
        [id]: value && { ...value, base: current[id]?.base ?? value.base },
      }));
    }
    function clearMatchingText(id: string, text: string) {
      // A failed save may have been undone while the write was in flight.
      // A confirmed match clears only that text, never results or newer edits.
      setDrafts((current) =>
        current[id]?.text === text ? { ...current, [id]: undefined } : current,
      );
    }
    function saved(id: string, text: string, modified: string) {
      // A text autosave can finish while the clinician starts entering results.
      setResults((current) => {
        const edits = current[id];
        return edits
          ? { ...current, [id]: { ...edits, base: modified } }
          : current;
      });
      setDrafts((current) => {
        const draft = current[id];
        if (!draft) return current;
        // Keep typing during a save. Only release the exact text acknowledged by CARE.
        return {
          ...current,
          [id]: draft.text === text ? undefined : { ...draft, base: modified },
        };
      });
    }
    return { drafts, write, saved, clearMatchingText, results, editResults };
  }, [drafts, results]);
  return (
    <DraftContext.Provider value={value}>{children}</DraftContext.Provider>
  );
}

export function useConclusionDraft(id: string, source: Draft["source"]) {
  const context = useContext(DraftContext);
  const client = useQueryClient();
  if (!context)
    throw new Error("Report drafts require the order's report workflow");
  return {
    draft: context.drafts[id],
    resultDraft: context.results[id],
    editResults: (update: UpdateResults) => context.editResults(id, update),
    saved: context.saved,
    clearMatchingText: context.clearMatchingText,
    discard: () => {
      context.write(id);
      context.editResults(id, () => undefined);
    },
    setConclusion: (text: string, base: string, persisted: string) => {
      // Keep an undo during a save until the server confirms which text won.
      const reverted =
        text === persisted &&
        !client.isMutating({ mutationKey: ["report-save", id] });
      context.write(id, reverted ? undefined : { text, source, base });
    },
  };
}

export function useHasPendingReportEdits() {
  const context = useContext(DraftContext);
  return (
    !!context &&
    (Object.values(context.drafts).some(Boolean) ||
      Object.values(context.results).some((value) => value?.observations))
  );
}
