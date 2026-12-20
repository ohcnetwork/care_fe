import { useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import type { DiagnosticReportRead } from "@/types/emr/diagnosticReport/diagnosticReport";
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

/** A text save in flight: the newest text queued behind it, then release. */
interface PendingTextSave {
  take: () => string | undefined;
  finish: () => void;
}

interface DraftContextValue {
  drafts: Drafts;
  results: ResultDrafts;
  editResults: (id: string, update: UpdateResults) => void;
  startTextSave: (id: string) => PendingTextSave;
  queueText: (id: string, text?: string) => void;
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
  // A pending text save can outlive the panel that started it. All editors
  // on this order invalidate its queued snapshot when a newer edit replaces it.
  const textSaves = useRef(new Map<string, { queued?: string }>());
  const value = useMemo(() => {
    function startTextSave(id: string): PendingTextSave {
      const pending: { queued?: string } = {};
      textSaves.current.set(id, pending);
      return {
        take() {
          const text = pending.queued;
          pending.queued = undefined;
          return text;
        },
        finish() {
          textSaves.current.delete(id);
        },
      };
    }
    function queueText(id: string, text?: string) {
      const pending = textSaves.current.get(id);
      if (pending) pending.queued = text;
    }
    function editResults(id: string, update: UpdateResults) {
      queueText(id);
      setResults((previous) => ({ ...previous, [id]: update(previous[id]) }));
    }
    function write(id: string, value?: Draft) {
      queueText(id);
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
      startTextSave,
      queueText,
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
      // A detail request started before this write may still contain the old text.
      const queryKey = ["diagnosticReport", id];
      void client.cancelQueries({ queryKey, exact: true });
      client.setQueryData(queryKey, report);
      context.clearMatchingText(id, report.conclusion ?? "");
    },
    startTextSave: () => context.startTextSave(id),
    queueText: (text: string) => context.queueText(id, text),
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
