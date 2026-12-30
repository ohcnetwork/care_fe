import { GraduationCap, Languages } from "lucide-react";
import { useTranslation } from "react-i18next";

import { useUserLanguages } from "@/components/Users/UserLanguageSelect";

import { useUserDegrees } from "@/hooks/useUserDegrees";

import { UserReadMinimal } from "@/types/user/user";

interface PractitionerProfileProps {
  user: UserReadMinimal;
}

export function PractitionerProfile({ user }: PractitionerProfileProps) {
  const { t } = useTranslation();
  const qualifications = user.qualification ?? [];
  const languages = user.communication ?? [];
  const { getDegreeName } = useUserDegrees({
    enabled: qualifications.length > 0,
  });
  const { languageName } = useUserLanguages({ enabled: languages.length > 0 });

  if (!qualifications.length && !languages.length) {
    return null;
  }

  return (
    <dl
      aria-label={t("practitioner_profile")}
      className="mt-2 space-y-3 rounded-lg border border-border bg-soft-background p-3 text-sm"
    >
      {qualifications.length > 0 && (
        <div className="space-y-1 break-words">
          <dt className="flex items-center gap-2 text-xs text-soft-foreground">
            <GraduationCap
              className="size-4 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
            {t("profile_qualifications")}
          </dt>
          {qualifications.map((qualification, index) => (
            <dd key={index} className="pl-6">
              <p>
                <span className="font-medium">
                  {getDegreeName(qualification.degree)}
                </span>
                {qualification.issuer && `, ${qualification.issuer}`}
              </p>
              {qualification.registration_number && (
                <p className="text-xs text-soft-foreground">
                  {t("registration_number")}:{" "}
                  {qualification.registration_number}
                </p>
              )}
            </dd>
          ))}
        </div>
      )}
      {languages.length > 0 && (
        <div className="space-y-1 break-words">
          <dt className="flex items-center gap-2 text-xs text-soft-foreground">
            <Languages
              className="size-4 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
            {t("profile_communication")}
          </dt>
          <dd className="pl-6">
            {languages
              .map(({ language }) => languageName(language.code))
              .join(", ")}
          </dd>
        </div>
      )}
    </dl>
  );
}
