import { X } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@/components/ui/item";
import {
  Sheet,
  SheetBody,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";

import UserSelector from "@/components/Common/UserSelector";
import ValueSetSelect from "@/components/Questionnaire/ValueSetSelect";

import { Code } from "@/types/base/code/code";
import { CareTeamResponse } from "@/types/careTeam/careTeam";
import { UserReadMinimal } from "@/types/user/user";
import { formatName } from "@/Utils/utils";

interface Props {
  facilityId: string;
  value: CareTeamResponse[];
  onChange: (members: CareTeamResponse[]) => void;
  trigger: React.ReactNode;
}

/** Collects care team members for the admission. The caller saves them. */
export function AdmissionCareTeamSheet({
  facilityId,
  value,
  onChange,
  trigger,
}: Props) {
  const { t } = useTranslation();
  const [user, setUser] = useState<UserReadMinimal>();
  const [role, setRole] = useState<Code | null>(null);

  const addMember = () => {
    if (!user || !role) return;
    if (value.some(({ member }) => member.id === user.id)) {
      toast.error(t("member_already_added"));
      return;
    }
    onChange([...value, { member: user, role }]);
    setUser(undefined);
    setRole(null);
  };

  return (
    <Sheet>
      <SheetTrigger asChild>{trigger}</SheetTrigger>
      <SheetContent size="md" className="overflow-hidden">
        <SheetHeader>
          <SheetTitle>{t("manage_care_team")}</SheetTitle>
          <SheetDescription>
            {t("admission_care_team_description")}
          </SheetDescription>
        </SheetHeader>
        <SheetBody>
          <div className="space-y-4">
            <div className="flex flex-col gap-2">
              <UserSelector
                selected={user}
                onChange={setUser}
                placeholder={t("select_member")}
                facilityId={facilityId}
              />
              <ValueSetSelect
                system="system-practitioner-role-code"
                value={role}
                onSelect={setRole}
                placeholder={t("select_role")}
              />
              <Button
                type="button"
                variant="outline"
                onClick={addMember}
                disabled={!user || !role}
              >
                {t("add")}
              </Button>
            </div>
            {value.length > 0 && (
              <ItemGroup>
                {value.map(({ member, role }) => (
                  <Item
                    key={member.id}
                    role="listitem"
                    size="sm"
                    variant="outline"
                  >
                    <ItemContent className="min-w-0">
                      <ItemTitle className="line-clamp-none break-words">
                        {formatName(member)}
                      </ItemTitle>
                      <ItemDescription>
                        {role.display || role.code}
                      </ItemDescription>
                    </ItemContent>
                    <ItemActions>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={t("remove")}
                        onClick={() =>
                          onChange(
                            value.filter((m) => m.member.id !== member.id),
                          )
                        }
                      >
                        <X className="size-4" />
                      </Button>
                    </ItemActions>
                  </Item>
                ))}
              </ItemGroup>
            )}
          </div>
        </SheetBody>
        <SheetFooter>
          <SheetClose asChild>
            <Button type="button">{t("done")}</Button>
          </SheetClose>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
