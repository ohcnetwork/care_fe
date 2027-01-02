import { SubmitEvent, useId, useState } from "react";
import { Trans, useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

const SUGGESTED_REASONS = [
  "archive_reason__duplicate",
  "archive_reason__wrong_patient",
  "archive_reason__wrong_file",
  "archive_reason__unreadable",
];

/** Asks why a file is being archived, then archives it. */
export function FileArchiveForm({
  fileName,
  onSubmit,
  onCancel,
  className,
  actionsClassName,
}: {
  fileName: string;
  onSubmit: (reason: string) => Promise<unknown>;
  onCancel: () => void;
  className?: string;
  actionsClassName?: string;
}) {
  const { t } = useTranslation();
  const reasonId = useId();
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const trimmed = reason.trim();

  const submit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!trimmed) return;
    setPending(true);
    try {
      await onSubmit(trimmed);
    } finally {
      setPending(false);
    }
  };

  return (
    <form onSubmit={submit} className={cn("flex flex-col gap-4", className)}>
      <p className="text-sm text-muted-foreground">
        <Trans
          i18nKey="file_archive_explainer"
          values={{ name: fileName }}
          components={{
            strong: (
              <strong className="font-semibold break-all text-foreground" />
            ),
          }}
        />
      </p>
      <div className="flex flex-col gap-2">
        <Label htmlFor={reasonId}>
          {t("reason")}
          <span aria-hidden className="text-destructive">
            *
          </span>
        </Label>
        <Textarea
          id={reasonId}
          rows={4}
          required
          autoFocus
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder={t("file_archive_reason_placeholder")}
        />
        <div
          role="group"
          aria-label={t("suggested_reasons")}
          className="flex flex-wrap gap-1.5"
        >
          {SUGGESTED_REASONS.map((key) => (
            <Button
              key={key}
              type="button"
              variant="outline"
              size="xs"
              className="rounded-full font-medium"
              onClick={() => setReason(t(key))}
            >
              {t(key)}
            </Button>
          ))}
        </div>
      </div>
      <div className={cn("flex justify-end gap-2", actionsClassName)}>
        <Button type="button" variant="outline" onClick={onCancel}>
          {t("cancel")}
        </Button>
        <Button
          type="submit"
          variant="destructive-solid"
          disabled={!trimmed || pending}
        >
          {t("archive_file")}
        </Button>
      </div>
    </form>
  );
}
