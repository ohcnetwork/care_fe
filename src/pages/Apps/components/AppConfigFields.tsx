import { useTranslation } from "react-i18next";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";

import { humanize } from "@/Utils/appStore";

const isBooleanValue = (value?: string) =>
  value === "true" || value === "false";

interface AppConfigFieldsProps {
  /** The current values, keyed by setting. */
  values: Record<string, string>;
  /** The store's defaults: a `true`/`false` default renders as a switch. */
  defaults?: Record<string, string>;
  onChange: (key: string, value: string) => void;
  /** Mark blank settings as required. */
  showErrors?: boolean;
  disabled?: boolean;
}

/** An app's install-time settings, labelled in plain words. */
export function AppConfigFields({
  values,
  defaults = {},
  onChange,
  showErrors,
  disabled,
}: AppConfigFieldsProps) {
  const { t } = useTranslation();

  return (
    <div className="space-y-4">
      {Object.keys(values).map((key) => {
        const id = `app-config-${key}`;
        const value = values[key] ?? "";

        if (isBooleanValue(defaults[key] ?? value)) {
          return (
            <div
              key={key}
              className="flex items-center justify-between gap-4 rounded-lg border border-border p-3"
            >
              <div className="min-w-0 space-y-0.5">
                <Label htmlFor={id}>{humanize(key)}</Label>
                <p className="truncate font-mono text-xs text-muted-foreground">
                  {key}
                </p>
              </div>
              <Switch
                id={id}
                checked={value === "true"}
                onCheckedChange={(checked) => onChange(key, String(checked))}
                disabled={disabled}
              />
            </div>
          );
        }

        const isMissing = showErrors && !value.trim();
        return (
          <div key={key} className="space-y-1.5">
            <Label htmlFor={id}>{humanize(key)}</Label>
            <Input
              id={id}
              value={value}
              onChange={(event) => onChange(key, event.target.value)}
              aria-invalid={isMissing || undefined}
              aria-describedby={`${id}-hint`}
              disabled={disabled}
            />
            <p
              id={`${id}-hint`}
              className={
                isMissing
                  ? "text-xs text-destructive"
                  : "font-mono text-xs text-muted-foreground"
              }
            >
              {isMissing ? t("app_store_setting_required") : key}
            </p>
          </div>
        );
      })}
    </div>
  );
}
