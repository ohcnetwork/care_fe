import { Toolbar } from "@base-ui/react/toolbar";
import { rootEditor$ } from "@mdxeditor/editor";
import { useCellValue } from "@mdxeditor/gurx";
import { $getRoot } from "lexical";
import { Sparkles } from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { TooltipComponent } from "@/components/ui/tooltip";

import { enhanceReport } from "@/components/Common/enhanceReport";
import type { RichTextEditorProps } from "@/components/Common/RichTextEditor";

export const ReportEnhanceContext =
  createContext<RichTextEditorProps["reportAssistant"]>(undefined);

const messages = {
  changed: "report_ai_enhance_changed",
  error: "report_ai_enhance_error",
  limit: "report_ai_enhance_limit",
  unchanged: "report_ai_enhance_unchanged",
} as const;

// The desktop and mobile toolbars share a request, including across resizes.
export function useReportEnhance(readOnly: boolean) {
  const { t } = useTranslation();
  const assistant = useContext(ReportEnhanceContext);
  const root = useCellValue(rootEditor$);
  const editor = assistant && !readOnly ? root : null;
  const request = useRef<AbortController | null>(null);
  const [status, setStatus] = useState<"busy" | keyof typeof messages>();
  const busy = status === "busy";
  const hasText = useSyncExternalStore(
    useCallback(
      (listener) => editor?.registerTextContentListener(listener) ?? (() => {}),
      [editor],
    ),
    () =>
      !!editor?.getEditorState().read(() => $getRoot().getTextContent().trim()),
  );

  useLayoutEffect(
    () => () => {
      request.current?.abort();
      request.current = null;
      setStatus(undefined);
    },
    [editor, assistant?.id],
  );

  useLayoutEffect(() => {
    if (!status || status === "busy") return;
    return editor?.registerTextContentListener(() => setStatus(undefined));
  }, [editor, status]);

  async function enhance() {
    if (!editor || !assistant?.draft) return;
    if (request.current) {
      request.current.abort();
      request.current = null;
      setStatus(undefined);
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setStatus("busy");
    try {
      const result = await enhanceReport(
        editor,
        assistant.draft,
        controller.signal,
      );
      if (!controller.signal.aborted) setStatus(result);
    } catch {
      if (!controller.signal.aborted) setStatus("error");
    } finally {
      if (request.current === controller) request.current = null;
    }
  }

  if (!assistant?.draft || !editor) return {};
  const label = busy ? t("cancel") : t("report_ai_enhance");
  return {
    button: (
      <TooltipComponent
        content={
          busy
            ? label
            : t("report_ai_enhance_hint", {
                provider: assistant.provider,
              })
        }
      >
        <Toolbar.Button
          render={<Button type="button" variant="ghost" size="sm" />}
          className="h-11 min-w-11 px-2 text-primary md:h-8"
          aria-label={label}
          disabled={!busy && !hasText}
          focusableWhenDisabled={false}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => void enhance()}
        >
          {busy ? <Spinner /> : <Sparkles aria-hidden="true" />}
          <span className="hidden md:inline">{label}</span>
        </Toolbar.Button>
      </TooltipComponent>
    ),
    message: status && status !== "busy" && (
      <p
        role={status === "error" ? "alert" : "status"}
        className={
          status === "error"
            ? "px-3 pt-2 text-xs text-destructive"
            : "px-3 pt-2 text-xs text-muted-foreground"
        }
      >
        {t(messages[status])}
      </p>
    ),
  };
}
