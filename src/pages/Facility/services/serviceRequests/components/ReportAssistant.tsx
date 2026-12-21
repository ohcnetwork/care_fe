import { LoaderCircle, Sparkles, Square } from "lucide-react";
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";

import type { ReportAssistant } from "@/pluginTypes";

import { insertSuggestions } from "./plainReportText";

interface Props {
  assistant: ReportAssistant;
  reportId: string;
  text: string;
  edit: (text: string) => void;
}

export function StudyReview({ assistant, reportId, text, edit }: Props) {
  const { t } = useTranslation();
  const active = useRef<AbortController | null>(null);
  const current = useRef({ text, edit });
  const [status, setStatus] = useState<"idle" | "busy" | "failed" | "empty">(
    "idle",
  );
  const labels: Parameters<typeof insertSuggestions>[2] = {
    series: {
      technique: t("report_ai_technique"),
      impression: t("report_ai_impression"),
      acquisition: (key) =>
        t("report_ai_ct_series", {
          total: key.total,
          spacing: Number(key.spacingMm.toFixed(3)),
        }),
      images: t("report_ai_key_images"),
      caption: (key) => {
        const values = {
          number: key.number,
          distance: Number(Math.abs(key.offsetMm).toFixed(2)),
        };
        if (!key.offsetMm) return t("report_ai_target", values);
        return key.offsetMm < 0
          ? t("report_ai_below", values)
          : t("report_ai_above", values);
      },
    },
    section: t("report_ai_findings"),
    heading: t("report_ai_heading"),
    figure: (number: number) => t("report_ai_figure", { number }),
  };
  const applied = text.includes(labels.heading);
  const { reviewed, total, volume } = assistant;

  useLayoutEffect(() => {
    current.current = { text, edit };
  }, [text, edit]);
  useLayoutEffect(
    () => () => {
      active.current?.abort();
      active.current = null;
    },
    [],
  );

  async function analyze() {
    if (active.current || applied || !assistant.analyze) return;
    const controller = new AbortController();
    active.current = controller;
    setStatus("busy");
    try {
      const suggestions = await assistant.analyze(reportId, controller.signal);
      if (controller.signal.aborted) return;
      // Use the current editor contents, including edits made during inference.
      const latest = current.current;
      if (suggestions.length)
        latest.edit(insertSuggestions(latest.text, suggestions, labels));
      setStatus(suggestions.length ? "idle" : "empty");
    } catch {
      if (!controller.signal.aborted) setStatus("failed");
    } finally {
      if (active.current === controller) active.current = null;
    }
  }

  const startRequested = useEffectEvent(() => {
    assistant.acknowledge();
    void analyze();
  });
  useEffect(() => {
    if (!assistant.requested) return;
    // Wait for the selected report to mount. Switching reports or sessions
    // cancels the scheduled click before a request can leave this editor.
    const frame = requestAnimationFrame(() => startRequested());
    return () => cancelAnimationFrame(frame);
  }, [assistant.requested]);

  if (applied || status === "empty") {
    return (
      <p
        role="status"
        className="flex items-start gap-2 text-xs text-muted-foreground"
      >
        <Sparkles className="size-4 shrink-0 text-primary" />
        {t(applied ? "report_ai_ready" : "report_ai_empty")}
      </p>
    );
  }

  if (status === "busy") {
    const progress =
      reviewed === total
        ? t("report_ai_figures")
        : t("report_ai_progress", { reviewed, total });
    return (
      <div className="flex items-center gap-3">
        {volume && reviewed === 0 ? (
          <p
            role="status"
            className="flex flex-1 items-center gap-2 text-xs font-medium"
          >
            <LoaderCircle
              aria-hidden="true"
              className="size-4 shrink-0 text-primary motion-safe:animate-spin"
            />
            {t("report_ai_volume_progress", { total })}
          </p>
        ) : (
          <div className="flex-1 space-y-1">
            <p role="status" className="text-xs font-medium">
              {progress}
            </p>
            <Progress aria-label={progress} value={reviewed} max={total} />
          </div>
        )}
        <Button
          size="sm"
          variant="ghost"
          type="button"
          onClick={() => {
            active.current?.abort();
            active.current = null;
            setStatus("idle");
          }}
        >
          <Square />
          {t("report_ai_cancel")}
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <Button
        size="sm"
        type="button"
        variant="outline"
        onClick={() => void analyze()}
      >
        <Sparkles />
        {t(reviewed ? "report_ai_resume" : "report_ai_analyze")}
      </Button>
      {status === "failed" && (
        <p role="alert" className="text-xs text-destructive">
          {t("report_ai_error")}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        {t(volume ? "report_ai_volume_disclosure" : "report_ai_disclosure", {
          total,
          provider: assistant.provider,
        })}
      </p>
    </div>
  );
}
