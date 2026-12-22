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
  const { degreeName } = useUserDegrees({ enabled: qualifications.length > 0 });
  const { languageName } = useUserLanguages();

  if (!qualifications.length && !languages.length) {
    return null;
  }

  return (
    <dl
      aria-label={t("practitioner_profile")}
      className="mt-2 space-y-3 rounded-lg border border-border bg-soft-background p-3 text-sm"
    >
      {qualifications.length > 0 && (
        <div className="flex gap-2">
          <GraduationCap
            className="mt-0.5 size-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
          <div className="min-w-0 space-y-1 break-words">
            <dt className="text-xs text-soft-foreground">
              {t("profile_qualifications")}
            </dt>
            {qualifications.map((qualification, index) => (
              <dd key={index}>
                <p>
                  <span className="font-medium">
                    {degreeName(qualification.degree)}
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
        </div>
      )}
      {languages.length > 0 && (
        <div className="flex gap-2">
          <Languages
            className="mt-0.5 size-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
          <div className="min-w-0 space-y-1 break-words">
            <dt className="text-xs text-soft-foreground">
              {t("profile_communication")}
            </dt>
            <dd>
              {languages
                .map(({ language }) => languageName(language.code))
                .join(", ")}
            </dd>
          </div>
        </div>
      )}
    </dl>
  );
}
