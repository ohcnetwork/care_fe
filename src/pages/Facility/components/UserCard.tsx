import { CalendarPlus } from "lucide-react";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import { navigate } from "@/lib/router/navigate";
import { cn } from "@/lib/utils";

import { Button } from "@/components/ui/button";

import { Avatar } from "@/components/Common/Avatar";

import { useAuthContext } from "@/hooks/useAuthUser";

import { isPatientTokenActive } from "@/Utils/patientToken";
import { formatName } from "@/Utils/utils";
import { storeUserInLocalStorage } from "@/types/scheduling/schedule";
import { PublicUserRead } from "@/types/user/user";

interface Props {
  user: PublicUserRead;
  className?: string;
  facilityId: string;
}

export function FacilityUserCard({ user, className, facilityId }: Props) {
  const { t } = useTranslation();
  const { patientToken: tokenData } = useAuthContext();

  const returnLink = useMemo(() => {
    const booking = `/facility/${facilityId}/appointments/${user.id}/book-appointment`;
    if (isPatientTokenActive(tokenData)) return booking;
    return `/facility/${facilityId}/appointments/${user.id}/otp/send`;
  }, [tokenData, facilityId, user.id]);

  return (
    <article
      className={cn(
        "flex flex-col gap-4 rounded-xl border bg-card p-4 shadow-xs transition-[box-shadow,border-color] hover:border-gray-300 hover:shadow-md",
        className,
      )}
    >
      <div className="flex min-w-0 items-center gap-3">
        <div className="size-14 shrink-0">
          <Avatar
            imageUrl={user.profile_picture_url}
            name={formatName(user, true)}
            className="rounded-lg after:rounded-lg"
          />
        </div>
        <div className="min-w-0">
          <h3 className="truncate text-base font-semibold">
            {formatName(user)}
          </h3>
          <p className="text-sm text-muted-foreground">{t("practitioner")}</p>
        </div>
      </div>
      <Button
        variant="outline"
        className="mt-auto w-full"
        onClick={() => {
          storeUserInLocalStorage(user);
          navigate({ href: returnLink });
        }}
      >
        <CalendarPlus />
        {t("book_appointment")}
      </Button>
    </article>
  );
}
