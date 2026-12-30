import {
  createContext,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";

interface Draft {
  text: string;
  source: "results" | "review";
}
type Drafts = Record<string, Draft | undefined>;

interface DraftContextValue {
  drafts: Drafts;
  write: (id: string, value?: Draft) => void;
}

interface ReportConclusionDraftsProps {
  children: ReactNode;
}

// Results and Review are two mounted views of the same report on one order.
// Keep one transient value per report, including its inline figure references.
const DraftContext = createContext<DraftContextValue | null>(null);

export function ReportConclusionDrafts({
  children,
}: ReportConclusionDraftsProps) {
  const [drafts, setDrafts] = useState<Drafts>({});
  const value = useMemo(() => {
    function write(id: string, value?: Draft) {
      setDrafts((current) => ({ ...current, [id]: value }));
    }
    return { drafts, write };
  }, [drafts]);
  return (
    <DraftContext.Provider value={value}>{children}</DraftContext.Provider>
  );
}

export function useConclusionDraft(id: string, source: Draft["source"]) {
  const context = useContext(DraftContext);
  if (!context)
    throw new Error("Report drafts require the order's report workflow");
  return {
    draft: context.drafts[id],
    setConclusion: (text?: string) =>
      context.write(id, text === undefined ? undefined : { text, source }),
  };
}
