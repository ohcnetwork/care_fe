import { SubmitEvent, useState } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { Button } from "@/components/ui/button";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";

import { normalizeExtension } from "@/components/Files/FileViewer/fileKind";

/** Renames a file. The extension stays as it is. */
export function FileRenameForm({
  name,
  extension,
  onSubmit,
  onCancel,
  actionsClassName,
}: {
  name: string;
  extension: string;
  onSubmit: (name: string) => Promise<unknown>;
  onCancel: () => void;
  actionsClassName?: string;
}) {
  const { t } = useTranslation();
  const [value, setValue] = useState(name);
  const [pending, setPending] = useState(false);
  const trimmed = value.trim();
  const ext = normalizeExtension(extension);

  const submit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!trimmed) return;
    if (trimmed === name) return onCancel();
    setPending(true);
    try {
      await onSubmit(trimmed);
    } finally {
      setPending(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <InputGroup>
        <InputGroupInput
          aria-label={t("file_name")}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onFocus={(event) => event.target.select()}
          autoFocus
          aria-invalid={!trimmed}
        />
        {ext && (
          <InputGroupAddon align="inline-end" className="text-soft-foreground">
            .{ext}
          </InputGroupAddon>
        )}
      </InputGroup>
      {!trimmed && (
        <p className="text-sm text-destructive">{t("please_enter_a_name")}</p>
      )}
      <div className={cn("flex justify-end gap-2", actionsClassName)}>
        <Button type="button" variant="outline" onClick={onCancel}>
          {t("cancel")}
        </Button>
        <Button type="submit" disabled={!trimmed || pending}>
          {t("save")}
        </Button>
      </div>
    </form>
  );
}
