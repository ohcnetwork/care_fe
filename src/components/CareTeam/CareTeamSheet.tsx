import {
  useMutation,
  useMutationState,
  useQueryClient,
} from "@tanstack/react-query";
import { MoreVertical, Plus, UserRound, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

import { Avatar } from "@/components/Common/Avatar";
import ConfirmActionDialog from "@/components/Common/ConfirmActionDialog";
import { AdmissionCareTeamPicker } from "@/components/Encounter/AdmissionCareTeamPicker";

import mutate from "@/Utils/request/mutate";
import { formatName } from "@/Utils/utils";
import { Code } from "@/types/base/code/code";
import { CareTeamMember, toCareTeamMembers } from "@/types/careTeam/careTeam";
import careTeamApi from "@/types/careTeam/careTeamApi";
import { EncounterRead } from "@/types/emr/encounter/encounter";
import { UserReadMinimal } from "@/types/user/user";

type CareTeamSheetProps = {
  encounter: EncounterRead;
  canWrite: boolean;
  open?: boolean;
  setOpen?: (open: boolean) => void;
};

export function CareTeamEmptyState() {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-[200px] flex-col items-center justify-center gap-1 p-8 text-center">
      <div className="rounded-full bg-secondary/10 p-3">
        <UserRound className="text-3xl text-gray-500" />
      </div>
      <div className="max-w-[300px] space-y-1">
        <h3 className="font-medium">{t("no_care_team_members")}</h3>
      </div>
    </div>
  );
}

export function CareTeamSheet({
  encounter,
  canWrite,
  ...props
}: CareTeamSheetProps) {
  const { t } = useTranslation();
  const [open, _setOpen] = useState(false);
  const queryClient = useQueryClient();
  const [isAdding, setIsAdding] = useState(false);
  const [memberToRemove, setMemberToRemove] = useState<
    UserReadMinimal | undefined
  >();

  useEffect(() => {
    if (props.open != null) {
      _setOpen(props.open);
    }
  }, [props.open]);

  const setOpen = (open: boolean) => {
    _setOpen(open);
    props.setOpen?.(open);
  };

  // Reset state when sheet is closed
  useEffect(() => {
    if (!open) {
      setIsAdding(false);
      setMemberToRemove(undefined);
    }
  }, [open]);

  const encounterKey = ["encounter", encounter.id];
  // Each save replaces the whole team, so saves must run in order.
  const scope = { id: `care-team-${encounter.id}` };
  const setCareTeam = mutate(careTeamApi.setCareTeam, {
    pathParams: { encounterId: encounter.id },
  });

  const { mutate: saveCareTeam, isPending: isSaving } = useMutation({
    scope,
    mutationFn: setCareTeam,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: encounterKey }),
  });

  const addMemberKey = ["care-team-add", encounter.id];
  const { mutate: addMember } = useMutation({
    mutationKey: addMemberKey,
    scope,
    // Built from the team as last saved when it runs, so a failed pick isn't
    // carried into the picks queued behind it.
    mutationFn: (member: CareTeamMember) => {
      const saved =
        queryClient.getQueryData<EncounterRead>(encounterKey)?.care_team ??
        encounter.care_team;
      return setCareTeam({ members: [...toCareTeamMembers(saved), member] });
    },
    // Pending until the refetch lands, so the next pick sees this one.
    onSuccess: () => {
      toast.success(t("member_added_successfully"));
      return queryClient.invalidateQueries({ queryKey: encounterKey });
    },
  });
  const pendingAdds = useMutationState({
    filters: { mutationKey: addMemberKey, status: "pending" },
    select: (mutation) => mutation.state.variables as CareTeamMember,
  });
  const isPending = isSaving || pendingAdds.length > 0;

  const handleAddMember = (member: UserReadMinimal, role: Code) => {
    addMember({ user_id: member.id, role });
  };

  const confirmRemoveMember = (member: UserReadMinimal) => {
    setMemberToRemove(member);
  };

  const handleRemoveMember = () => {
    if (!memberToRemove) return;

    const newMembers = encounter.care_team
      .filter((member) => member.member.id !== memberToRemove.id)
      .map((member) => ({
        user_id: member.member.id,
        role: member.role,
      }));

    saveCareTeam(
      {
        members: newMembers,
      },
      {
        onSuccess: () => {
          toast.success(t("member_removed_successfully"));
        },
      },
    );

    setMemberToRemove(undefined);
  };

  const handleMakePrimary = (index: number) => {
    if (index === 0) return; // Already primary

    // Create a new array with the selected member moved to the top
    const newMembers = [
      // First add the member that should be primary
      {
        user_id: encounter.care_team[index].member.id,
        role: encounter.care_team[index].role,
      },
      // Then add all other members except the one being moved
      ...encounter.care_team
        .filter((_, i) => i !== index)
        .map((member) => ({
          user_id: member.member.id,
          role: member.role,
        })),
    ];

    saveCareTeam(
      {
        members: newMembers,
      },
      {
        onSuccess: () => {
          toast.success(t("primary_member_updated"));
        },
      },
    );
  };

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent size="lg">
        <SheetHeader>
          <SheetTitle>
            {canWrite ? t("manage_care_team") : t("view_care_team")}
          </SheetTitle>
        </SheetHeader>

        <SheetBody>
          <div className="flex flex-col gap-3">
            {canWrite && (
              <AdmissionCareTeamPicker
                facilityId={encounter.facility.id}
                departments={encounter.organizations}
                departmentsHeading={t("departments")}
                memberIds={[
                  ...encounter.care_team.map(({ member }) => member.id),
                  ...pendingAdds.map(({ user_id }) => user_id),
                ]}
                open={isAdding}
                onOpenChange={setIsAdding}
                onPick={handleAddMember}
                trigger={
                  <Button variant="outline">
                    <Plus />
                    {t("admission_add_care_team_member")}
                  </Button>
                }
              />
            )}

            <div className="space-y-2">
              {encounter.care_team.length === 0 ? (
                <CareTeamEmptyState />
              ) : (
                encounter.care_team.map((member, index) => (
                  <div
                    key={member.member.id}
                    className="flex flex-col gap-2 rounded-lg border p-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Avatar
                          name={formatName(member.member, true)}
                          imageUrl={member.member?.profile_picture_url}
                          className="size-8"
                        />
                        <div>
                          <div className="flex items-center gap-2">
                            <p className="font-medium">
                              {formatName(member.member)}
                            </p>
                            {index === 0 && (
                              <Badge variant="primary" className="font-normal">
                                {t("primary")}
                              </Badge>
                            )}
                          </div>
                          <p className="text-sm text-gray-500">
                            {member.role.display}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 flex-col-reverse md:flex-row">
                        <div className="hidden md:block">
                          {canWrite && index !== 0 && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleMakePrimary(index)}
                              disabled={isPending}
                              className="cursor-pointer"
                            >
                              {t("mark_as_primary")}
                            </Button>
                          )}
                        </div>
                        {canWrite && (
                          <>
                            <div className="md:hidden">
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    aria-label={t("more_options")}
                                    disabled={isPending}
                                    className="cursor-pointer"
                                  >
                                    <MoreVertical className="size-4" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  {index !== 0 && (
                                    <DropdownMenuItem
                                      onClick={() => handleMakePrimary(index)}
                                      disabled={isPending}
                                    >
                                      {t("mark_as_primary")}
                                    </DropdownMenuItem>
                                  )}
                                  <DropdownMenuItem
                                    onClick={() =>
                                      confirmRemoveMember(member.member)
                                    }
                                    disabled={isPending}
                                    className="text-destructive"
                                  >
                                    {t("remove")}
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </div>

                            <div className="hidden md:block">
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label={t("remove")}
                                onClick={() =>
                                  confirmRemoveMember(member.member)
                                }
                                disabled={isPending}
                                className="cursor-pointer"
                              >
                                <X className="size-4" />
                              </Button>
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </SheetBody>

        <ConfirmActionDialog
          open={!!memberToRemove}
          onOpenChange={(open) => !open && setMemberToRemove(undefined)}
          title={t("confirm_removing_member")}
          description={t("confirm_removing_member_description", {
            member: memberToRemove ? formatName(memberToRemove) : "",
          })}
          onConfirm={handleRemoveMember}
          confirmText={t("remove")}
          variant="destructive"
        />
      </SheetContent>
    </Sheet>
  );
}
