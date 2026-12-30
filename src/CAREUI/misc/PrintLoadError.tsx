import type { UseQueryResult } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";

export default function PrintLoadError({
  message,
  failures,
}: {
  message: string;
  failures: Pick<UseQueryResult, "isFetching" | "refetch">[];
}) {
  const { t } = useTranslation();
  return (
    <div role="alert" className="flex flex-col items-center gap-3 p-4">
      <p>{message}</p>
      <Button
        variant="outline"
        disabled={failures.some((source) => source.isFetching)}
        onClick={() => {
          for (const source of failures) void source.refetch();
        }}
      >
        {t("retry")}
      </Button>
    </div>
  );
}
