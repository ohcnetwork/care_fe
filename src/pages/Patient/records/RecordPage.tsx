import { ChevronLeft, FileText } from "lucide-react";
import { useTranslation } from "react-i18next";

import { EmptyState } from "@/components/Common/EmptyState";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

import BackButton from "@/components/Common/BackButton";

import { HTTPError } from "@/Utils/request/types";

export function RecordPage({
  header,
  title,
  children,
  fallback = "/patient/records",
}: {
  header?: React.ReactNode;
  title?: string;
  children?: React.ReactNode;
  fallback?: string;
}) {
  const { t } = useTranslation();
  return (
    <div className="container mx-auto flex max-w-3xl flex-col gap-6 py-6 md:py-8">
      <div className="flex items-start gap-2">
        <BackButton
          fallback={fallback}
          variant="ghost"
          size="icon"
          aria-label={t("back")}
          title={t("back")}
          className="-ml-2 shrink-0"
        >
          <ChevronLeft aria-hidden="true" className="size-5" />
        </BackButton>
        {header ? (
          <div className="min-w-0 flex-1">{header}</div>
        ) : (
          title && <h1 className="sr-only">{title}</h1>
        )}
      </div>
      {children}
    </div>
  );
}

export function RecordFallback({
  isLoading,
  error,
  onRetry,
  errorTitle,
}: {
  isLoading: boolean;
  error: unknown;
  onRetry: () => void;
  errorTitle?: string;
}) {
  const { t } = useTranslation();

  if (isLoading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-24 w-full rounded-xl" />
        <Skeleton className="h-24 w-full rounded-xl" />
      </div>
    );
  }

  const notAvailable = error instanceof HTTPError && error.status === 404;
  return (
    <EmptyState
      className="rounded-xl border border-dashed bg-card"
      icon={<FileText className="size-6 text-muted-foreground" />}
      title={
        notAvailable
          ? t("record_not_available")
          : (errorTitle ?? t("could_not_load_records"))
      }
      description={
        notAvailable ? t("record_not_available_description") : undefined
      }
      action={
        notAvailable ? undefined : (
          <Button variant="outline" onClick={onRetry}>
            {t("retry")}
          </Button>
        )
      }
    />
  );
}
