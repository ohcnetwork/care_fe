import { GitPullRequestArrow, Settings2 } from "lucide-react";
import { useTranslation } from "react-i18next";

import { usePermissions } from "@/context/PermissionContext";
import { Organization } from "@/types/organization/organization";

import { ButtonHrefLink } from "@/components/Common/ButtonHrefLink";

export function OrganizationReferralLinks({
  organization,
}: {
  organization: Organization;
}) {
  const { t } = useTranslation();
  const { hasPermission } = usePermissions();
  const base =
    organization.org_type === "role" ? "responsibilities" : "organization";
  const canRead = hasPermission("can_read_referral", organization.permissions);
  const canManage = hasPermission(
    "can_manage_referral_availability",
    organization.permissions,
  );
  if (!canRead && !canManage) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {canRead && (
        <ButtonHrefLink
          href={`/${base}/${organization.id}/referrals`}
          variant="outline"
          size="sm"
        >
          <GitPullRequestArrow className="size-4" />
          {t("referrals")}
        </ButtonHrefLink>
      )}
      {canManage && (
        <ButtonHrefLink
          href={`/${base}/${organization.id}/settings/referrals`}
          variant="outline"
          size="sm"
        >
          <Settings2 className="size-4" />
          {t("referral_availability_settings")}
        </ButtonHrefLink>
      )}
    </div>
  );
}
