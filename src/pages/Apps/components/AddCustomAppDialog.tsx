import { type SubmitEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";

import { useInstallApp } from "@/pages/Apps/useAppStore";
import { PlugConfigMeta } from "@/types/plugConfig";

const META_TEMPLATE = JSON.stringify(
  { url: "", name: "", config: {} },
  null,
  2,
);

// A plug config slug is a single path segment: no separators, query or
// fragment delimiters, percent-escapes, or dot-only (".", "..") values.
const isValidSlug = (slug: string) =>
  !/[/\\?#%\s]/.test(slug) && !/^\.+$/.test(slug);

interface AddCustomAppDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Slugs already in use. */
  installedSlugs: Set<string>;
}

/** Install an app that isn't in the App Store, from its config. */
export function AddCustomAppDialog({
  open,
  onOpenChange,
  installedSlugs,
}: AddCustomAppDialogProps) {
  const { t } = useTranslation();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("app_store_add_custom_title")}</DialogTitle>
          <DialogDescription>
            {t("app_store_add_custom_description")}
          </DialogDescription>
        </DialogHeader>
        {open && (
          <CustomAppForm
            installedSlugs={installedSlugs}
            onClose={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function CustomAppForm({
  installedSlugs,
  onClose,
}: {
  installedSlugs: Set<string>;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [slug, setSlug] = useState("");
  const [rawMeta, setRawMeta] = useState(META_TEMPLATE);
  const [errors, setErrors] = useState<{ slug?: string; meta?: string }>({});
  const { mutate: install, isPending } = useInstallApp();

  const handleSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextErrors: typeof errors = {};
    const trimmedSlug = slug.trim();

    if (!trimmedSlug) {
      nextErrors.slug = t("app_store_custom_slug_required");
    } else if (!isValidSlug(trimmedSlug)) {
      nextErrors.slug = t("app_store_custom_slug_invalid");
    } else if (installedSlugs.has(trimmedSlug)) {
      nextErrors.slug = t("app_store_custom_slug_taken");
    }

    let meta: PlugConfigMeta | undefined;
    try {
      const parsed: unknown = JSON.parse(rawMeta);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        meta = parsed as PlugConfigMeta;
      }
    } catch {
      meta = undefined;
    }
    if (!meta) {
      nextErrors.meta = t("invalid_meta_json");
    } else if (typeof meta.url !== "string" || !meta.url.trim()) {
      nextErrors.meta = t("app_store_custom_url_required");
    }

    setErrors(nextErrors);
    if (nextErrors.slug || nextErrors.meta || !meta) {
      return;
    }

    install(
      { slug: trimmedSlug, meta },
      {
        onSuccess: () => {
          toast.success(t("app_store_installed_toast", { name: trimmedSlug }));
          onClose();
        },
      },
    );
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="custom-app-slug">{t("app_store_app_id")}</Label>
        <Input
          id="custom-app-slug"
          value={slug}
          onChange={(event) => setSlug(event.target.value)}
          autoComplete="off"
          spellCheck={false}
          aria-invalid={!!errors.slug || undefined}
          aria-describedby="custom-app-slug-hint"
          className="font-mono"
        />
        <p
          id="custom-app-slug-hint"
          className={
            errors.slug
              ? "text-xs text-destructive"
              : "text-xs text-muted-foreground"
          }
        >
          {errors.slug ?? t("app_store_custom_slug_hint")}
        </p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="custom-app-meta">
          {t("app_store_custom_config_label")}
        </Label>
        <Textarea
          id="custom-app-meta"
          value={rawMeta}
          onChange={(event) => setRawMeta(event.target.value)}
          rows={8}
          spellCheck={false}
          aria-invalid={!!errors.meta || undefined}
          aria-describedby="custom-app-meta-hint"
          className="field-sizing-fixed font-mono text-xs"
        />
        <p
          id="custom-app-meta-hint"
          className={
            errors.meta
              ? "text-xs text-destructive"
              : "text-xs text-muted-foreground"
          }
        >
          {errors.meta ?? t("app_store_custom_config_hint")}
        </p>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          {t("cancel")}
        </Button>
        <Button type="submit" disabled={isPending}>
          {isPending && <Spinner />}
          {t("app_store_add_custom_submit")}
        </Button>
      </DialogFooter>
    </form>
  );
}
