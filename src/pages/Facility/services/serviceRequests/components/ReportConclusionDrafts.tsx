import { useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import {
  DiagnosticReportStatus,
  type DiagnosticReportRead,
} from "@/types/emr/diagnosticReport/diagnosticReport";
import type { ObservationDefinitionRead } from "@/types/emr/observationDefinition/observationDefinition";

import type { ObservationsByDefinition } from "./diagnosticReportFormTypes";

interface ResultDraft {
  observations: ObservationsByDefinition | null;
  addedDefinitions: ObservationDefinitionRead[];
}
type ResultDrafts = Record<string, ResultDraft | undefined>;
type UpdateResults = (current?: ResultDraft) => ResultDraft | undefined;

interface Draft {
  text: string;
  source: "results" | "review" | "workspace";
}
type Drafts = Record<string, Draft | undefined>;

interface DraftContextValue {
  drafts: Drafts;
  results: ResultDrafts;
  editResults: (id: string, update: UpdateResults) => void;
  getDraft: (id: string) => Draft | undefined;
  discard: (id: string) => void;
  clearMatchingText: (id: string, text: string) => void;
  write: (id: string, value?: Draft) => void;
}

interface ReportConclusionDraftsProps {
  children: ReactNode;
}

// Results, Review and the report workspace edit the same report on one order.
// Keep one transient value per report, including its inline figure references.
const DraftContext = createContext<DraftContextValue | null>(null);

export function ReportConclusionDrafts({
  children,
}: ReportConclusionDraftsProps) {
  const [drafts, setDrafts] = useState<Drafts>({});
  const [results, setResults] = useState<ResultDrafts>({});
  // A scoped mutation may start after its editor closes. Read the current
  // order's draft at execution time and drop deferred writes on navigation.
  const latest = useRef(drafts);
  useLayoutEffect(() => {
    latest.current = drafts;
    return () => {
      latest.current = {};
    };
  }, [drafts]);

  const value = useMemo(() => {
    function discard(id: string) {
      setDrafts((current) =>
        current[id] ? { ...current, [id]: undefined } : current,
      );
      setResults((current) =>
        current[id] ? { ...current, [id]: undefined } : current,
      );
    }
    function editResults(id: string, update: UpdateResults) {
      setResults((previous) => ({ ...previous, [id]: update(previous[id]) }));
    }
    function write(id: string, value?: Draft) {
      setDrafts((current) => ({ ...current, [id]: value }));
    }
    function clearMatchingText(id: string, text: string) {
      // A failed save may have been undone while the write was in flight.
      // A confirmed match clears only that text, never results or newer edits.
      setDrafts((current) =>
        current[id]?.text === text ? { ...current, [id]: undefined } : current,
      );
    }
    return {
      drafts,
      write,
      clearMatchingText,
      results,
      editResults,
      getDraft: (id: string) => latest.current[id],
      discard,
    };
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
  const draft = context.drafts[id];
  const resultDraft = context.results[id];
  return {
    draft,
    resultDraft,
    editResults: (update: UpdateResults) => context.editResults(id, update),
    saved: (report: DiagnosticReportRead) => {
      // Cancel reads that started before this save, but keep any newer
      // result already fetched while the response was in flight.
      const queryKey = ["diagnosticReport", id];
      const current = client.getQueryData<DiagnosticReportRead>(queryKey);
      const superseded =
        current &&
        (current.status === DiagnosticReportStatus.final ||
          Date.parse(current.modified_date) > Date.parse(report.modified_date));
      if (!superseded) {
        void client.cancelQueries({ queryKey, exact: true });
        client.setQueryData(queryKey, report);
      }
      context.clearMatchingText(id, report.conclusion ?? "");
    },
    getDraft: () => context.getDraft(id),
    discard: context.discard,
    clearMatchingText: context.clearMatchingText,
    setConclusion: (text: string, persisted: string) => {
      // Keep an undo during a save until the server confirms which text won.
      const reverted =
        text === persisted &&
        !client.isMutating({ mutationKey: ["report-save", id] });
      context.write(id, reverted ? undefined : { text, source });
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
