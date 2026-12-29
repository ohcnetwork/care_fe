import { PencilLine } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

import { formatDateTime, formatName } from "@/Utils/utils";
import type { QuestionnaireResponse } from "@/types/questionnaire/questionnaireResponse";

/** Says what saving an edit does to the original response. */
export function EditResponseNotice({
  response,
  skipped,
}: {
  response: QuestionnaireResponse;
  skipped: number;
}) {
  const { t } = useTranslation();
  return (
    <Alert variant="info" className="mx-auto mb-4 w-full max-w-3xl">
      <PencilLine />
      <AlertTitle>{t("amending_questionnaire_response")}</AlertTitle>
      <AlertDescription>
        <p>
          {t("amending_questionnaire_response_description", {
            name: formatName(response.created_by),
            date: formatDateTime(response.created_date),
          })}
        </p>
        {skipped > 0 && (
          <p>{t("amend_response_skipped", { count: skipped })}</p>
        )}
      </AlertDescription>
    </Alert>
  );
}
