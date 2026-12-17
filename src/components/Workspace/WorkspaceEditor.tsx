import { useQuery } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { useTranslation } from "react-i18next";

import Page from "@/components/Common/Page";
import { FormSkeleton } from "@/components/Common/SkeletonLoading";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

import useAuthUser from "@/hooks/useAuthUser";

import {
  WorkspaceAuthContext,
  WorkspaceScope,
} from "@/types/workspace/workspace";
import workspaceApi from "@/types/workspace/workspaceApi";
import query from "@/Utils/request/query";

import { ButtonHrefLink } from "@/components/Common/ButtonHrefLink";
import { WorkspaceForm } from "./WorkspaceForm";

interface WorkspaceEditorProps {
  scope: WorkspaceScope;
  id?: string;
}

export function WorkspaceEditor({ scope, id }: WorkspaceEditorProps) {
  const { t } = useTranslation();
  const user = useAuthUser();
  const allowedContexts: WorkspaceAuthContext[] =
    scope.authContext === "instance"
      ? ["instance"]
      : ["facility", "facility_organization", "user"];
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["workspace", "configuration", user.id, id],
    queryFn: query(workspaceApi.get, { pathParams: { id: id ?? "" } }),
    enabled: !!id,
    retry: false,
  });

  if (id && isLoading) {
    return (
      <Page
        title={t("edit_workspace")}
        back={
          <ButtonHrefLink
            variant="outline"
            size="icon"
            href={scope.basePath}
            back
            aria-label={t("back")}
          >
            <ArrowLeft className="size-4" />
          </ButtonHrefLink>
        }
        className="space-y-6"
      >
        <FormSkeleton rows={6} />
      </Page>
    );
  }

  if (id && !data) {
    return (
      <Page
        title={t("workspaces")}
        back={
          <ButtonHrefLink
            variant="outline"
            size="icon"
            href={scope.basePath}
            back
            aria-label={t("back")}
          >
            <ArrowLeft className="size-4" />
          </ButtonHrefLink>
        }
        className="space-y-6"
      >
        <div className="space-y-4">
          <Alert variant="destructive">
            <AlertTitle>{t("error")}</AlertTitle>
            <AlertDescription>{t("workspace_load_error")}</AlertDescription>
          </Alert>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => refetch()}>
              {t("try_again")}
            </Button>
          </div>
        </div>
      </Page>
    );
  }

  return (
    <>
      {isError && (
        <Alert variant="destructive">
          <AlertDescription>{t("workspace_refresh_error")}</AlertDescription>
        </Alert>
      )}
      <WorkspaceForm
        key={`${user.id}:${scope.authContext}:${scope.facilityId ?? ""}:${id ?? "create"}`}
        scope={scope}
        existing={id ? data : undefined}
        allowedContexts={allowedContexts}
      />
    </>
  );
}
