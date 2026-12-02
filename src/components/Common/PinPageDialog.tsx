import { Pin } from "lucide-react";
import { ReactNode, useCallback, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import { useShortcutSubContext } from "@/context/ShortcutContext";
import useUserPreferences from "@/hooks/useUserPreferences";
import { useCurrentFacilitySilently } from "@/pages/Facility/utils/useCurrentFacility";
import { ShortcutBadge } from "@/Utils/keyboardShortcutComponents";

interface PinPageDialogProps {
  url?: string;
  /** Opens the dialog to add any link, instead of pinning the current page. */
  trigger?: ReactNode;
}

// Accept app paths and http(s) URLs; anything else (example.com, host:port) gets https://.
function normalizeLink(value: string) {
  const link = value.trim();
  if (!link) return "";
  return /^(\/|https?:\/\/)/i.test(link) ? link : `https://${link}`;
}

// Not URL.canParse: Safari 16 and Chrome < 120 lack it.
function isValidLink(link: string) {
  if (!link) return false;
  try {
    const { protocol } = new URL(link, window.location.origin);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

function PinPageDialog({ url, trigger }: PinPageDialogProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const { facilityId } = useCurrentFacilitySilently();
  const {
    addCustomLink,
    isCustomLink,
    removeCustomLink,
    isPending,
    canAddMoreLinks,
    maxCustomLinks,
  } = useUserPreferences({ facilityId });

  const [includeQueryParams, setIncludeQueryParams] = useState(false);
  const pathUrl = includeQueryParams
    ? window.location.pathname + window.location.search
    : window.location.pathname;
  const currentUrl = url ? url : pathUrl;
  // With a trigger, the dialog adds any link instead of pinning the current page.
  const isAddMode = !!trigger;
  const isAlreadyPinned = !isAddMode && isCustomLink(currentUrl);
  const isLimitReached = !canAddMoreLinks && !isAlreadyPinned;
  useShortcutSubContext(isAddMode ? undefined : "facility");

  const [title, setTitle] = useState("");
  const [linkInput, setLinkInput] = useState("");
  const link = normalizeLink(linkInput);
  const isLinkValid = isValidLink(link);
  const isDuplicate = isCustomLink(link);
  const canPin = !!facilityId && !!title.trim() && isLinkValid && !isDuplicate;

  // Reset fields when dialog opens
  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next) return;
    setIncludeQueryParams(false);
    if (isAddMode) {
      setTitle("");
      setLinkInput("");
    } else {
      // Try to get a sensible default title from the page
      setTitle(document.title?.replace(" | CARE", "") || "");
      setLinkInput(url ?? window.location.pathname);
    }
  };

  const handlePin = useCallback(() => {
    if (!canPin) return;
    setOpen(false);
    addCustomLink({
      link,
      title: title.trim(),
      facilityId,
    });
  }, [canPin, title, link, facilityId, addCustomLink]);

  const handleUnpin = useCallback(() => {
    setOpen(false);
    removeCustomLink(currentUrl);
  }, [currentUrl, removeCustomLink]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter" && !isAlreadyPinned && canPin && !isPending) {
        e.preventDefault();
        handlePin();
      }
    },
    [handlePin, isAlreadyPinned, canPin, isPending],
  );

  return (
    <>
      {!isAddMode && (
        <Button
          variant="outline"
          onClick={() => onOpenChange(true)}
          className="sr-only"
          tabIndex={-1}
          aria-label={
            isAlreadyPinned ? t("unpin_page_shortcut") : t("pin_page_shortcut")
          }
        >
          <ShortcutBadge actionId="pin-page" />
        </Button>
      )}
      <Dialog open={open} onOpenChange={onOpenChange}>
        {trigger && <DialogTrigger asChild>{trigger}</DialogTrigger>}
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Pin className="size-5" />
              {isAddMode
                ? t("add_link")
                : isAlreadyPinned
                  ? t("unpin_page")
                  : t("pin_page")}
            </DialogTitle>
            <DialogDescription>
              {isLimitReached
                ? t("pin_page_limit_reached", { max: maxCustomLinks })
                : isAlreadyPinned
                  ? t("pin_page_already_pinned_description")
                  : isAddMode
                    ? t("add_link_description")
                    : t("pin_page_description")}
            </DialogDescription>
          </DialogHeader>

          {isAlreadyPinned || isLimitReached ? (
            <div className="py-4">
              <p className="text-sm text-gray-600">
                {t("pin_page_current_url")}:{" "}
                <code className="bg-gray-100 px-1 py-0.5 rounded text-xs break-all">
                  {currentUrl}
                </code>
              </p>
            </div>
          ) : (
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="pin-title">{t("title")}</Label>
                <Input
                  id="pin-title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder={t("pin_page_title_placeholder")}
                  autoFocus
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="pin-url">{t("url")}</Label>
                <Input
                  id="pin-url"
                  value={linkInput}
                  onChange={(e) => setLinkInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder={t("add_link_url_placeholder")}
                  aria-invalid={!!linkInput.trim() && !isLinkValid}
                />
                {!!linkInput.trim() && !isLinkValid && (
                  <p className="text-sm text-red-500">{t("invalid_url")}</p>
                )}
                {isLinkValid && isDuplicate && (
                  <p className="text-sm text-red-500">
                    {t("link_already_pinned")}
                  </p>
                )}
                {!isAddMode && !url && (
                  <div className="flex items-center space-x-2">
                    <Checkbox
                      id="include-query-params"
                      checked={includeQueryParams}
                      onCheckedChange={(checked) => {
                        setIncludeQueryParams(checked === true);
                        setLinkInput(
                          checked === true
                            ? window.location.pathname + window.location.search
                            : window.location.pathname,
                        );
                      }}
                    />
                    <Label
                      htmlFor="include-query-params"
                      className="text-sm font-normal cursor-pointer"
                    >
                      {t("include_filters")}
                    </Label>
                  </div>
                )}
              </div>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              {t("cancel")}
            </Button>
            {isAlreadyPinned ? (
              <Button
                variant="destructive"
                onClick={handleUnpin}
                disabled={isPending}
              >
                {t("unbookmark_page")}
              </Button>
            ) : (
              <Button
                onClick={handlePin}
                disabled={isPending || !canPin || isLimitReached}
              >
                {isAddMode ? t("add_link") : t("bookmark_page")}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export default PinPageDialog;
