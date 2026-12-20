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
  saved: (id: string, text: string, modified: string) => void;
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
    return {
      drafts,
      write,
      saved,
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
    hasConflict: (modified: string) =>
      (!!draft && draft.base !== modified) ||
      (!!resultDraft?.observations && resultDraft.base !== modified),
    editResults: (update: UpdateResults) => context.editResults(id, update),
    saved: (report: DiagnosticReportRead) => {
      // A detail request started before this write may still contain the old text.
      const queryKey = ["diagnosticReport", id];
      void client.cancelQueries({ queryKey, exact: true });
      client.setQueryData(queryKey, report);
      context.saved(id, report.conclusion ?? "", report.modified_date);
    },
    startTextSave: () => context.startTextSave(id),
    queueText: (text: string) => context.queueText(id, text),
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
