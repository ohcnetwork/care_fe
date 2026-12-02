import { Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { MemberCard } from "@/components/ui/member-card";

import { AdmissionCareTeamPicker } from "@/components/Encounter/AdmissionCareTeamPicker";

import { Code } from "@/types/base/code/code";
import { CareTeamResponse } from "@/types/careTeam/careTeam";
import { FacilityOrganizationRead } from "@/types/facilityOrganization/facilityOrganization";
import { UserReadMinimal } from "@/types/user/user";
import { formatName } from "@/Utils/utils";

interface Props {
  facilityId: string;
  /** The admission's departments, offered to narrow the staff list. */
  departments: FacilityOrganizationRead[];
  value: CareTeamResponse[];
  onChange: (members: CareTeamResponse[]) => void;
}

/**
 * The admission's care team, picked in place. The first member is the
 * primary one, as on the encounter. The caller saves the team.
 */
export function AdmissionCareTeam({
  facilityId,
  departments,
  value,
  onChange,
}: Props) {
  const { t } = useTranslation();
  const [isAdding, setIsAdding] = useState(false);
  // The member whose role is being changed.
  const [editingId, setEditingId] = useState<string | null>(null);
  const memberIds = value.map(({ member }) => member.id);

  const setMember = (member: UserReadMinimal, role: Code) =>
    onChange(
      memberIds.includes(member.id)
        ? value.map((m) => (m.member.id === member.id ? { member, role } : m))
        : [...value, { member, role }],
    );

  const pickerProps = {
    facilityId,
    departments,
    memberIds,
    onPick: setMember,
  };

  return (
    <div className="space-y-2">
      {value.length > 0 && (
        <ul className="space-y-2">
          {value.map((current, index) => {
            const { member, role } = current;
            const name = formatName(member);
            return (
              <li key={member.id}>
                <MemberCard
                  name={name}
                  imageUrl={member.profile_picture_url}
                  description={role.display || role.code}
                  onRemove={() =>
                    onChange(value.filter((m) => m.member.id !== member.id))
                  }
                  removeLabel={t("admission_remove_care_team_member", {
                    name,
                  })}
                >
                  {index === 0 ? (
                    <Badge variant="primary" size="sm" className="shrink-0">
                      {t("primary")}
                    </Badge>
                  ) : (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      className="shrink-0 text-muted-foreground"
                      onClick={() =>
                        onChange([
                          current,
                          ...value.filter((m) => m.member.id !== member.id),
                        ])
                      }
                    >
                      {t("mark_as_primary")}
                    </Button>
                  )}
                  <AdmissionCareTeamPicker
                    {...pickerProps}
                    editing={member}
                    open={editingId === member.id}
                    onOpenChange={(open) =>
                      setEditingId(open ? member.id : null)
                    }
                    trigger={
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        className="shrink-0 text-muted-foreground"
                        aria-label={t("admission_change_role", { name })}
                      >
                        <Pencil />
                      </Button>
                    }
                  />
                </MemberCard>
              </li>
            );
          })}
        </ul>
      )}
      <AdmissionCareTeamPicker
        {...pickerProps}
        open={isAdding}
        onOpenChange={setIsAdding}
        trigger={
          value.length ? (
            <Button type="button" variant="outline" size="sm">
              <Plus />
              {t("admission_add_care_team_member")}
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              className="h-10 w-full justify-start gap-2 border-strong-border px-2.5 font-normal text-placeholder-foreground shadow-none!"
            >
              <Plus className="size-3" />
              {t("admission_add_care_team")}
            </Button>
          )
        }
      />
    </div>
  );
}
