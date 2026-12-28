import { ChevronDown, Plus, Trash2 } from "lucide-react";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { cn } from "@/lib/utils";

import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription } from "@/components/ui/empty";
import {
  FieldDescription,
  FieldError,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";

import UserSelector from "@/components/Common/UserSelector";
import ValueSetSelect from "@/components/Questionnaire/ValueSetSelect";

import { useFocusAddedRow } from "@/hooks/useFocusAddedRow";

import { formatName } from "@/Utils/utils";
import { CareTeamDraftMember } from "@/types/careTeam/careTeam";

interface Props {
  facilityId?: string;
  organizationId?: string;
  value: CareTeamDraftMember[];
  onChange: (value: CareTeamDraftMember[]) => void;
  showErrors?: boolean;
  disabled?: boolean;
  title?: string;
  titleVariant?: "legend" | "label";
  description?: string;
}

export function ReferralDefaultCareTeam({
  facilityId,
  organizationId,
  value,
  onChange,
  showErrors,
  disabled,
  title,
  titleVariant = "label",
  description,
}: Props) {
  const { t } = useTranslation();
  const errorIdPrefix = useId();
  const memberErrorId = (index: number) => `${errorIdPrefix}-member-${index}`;
  const roleErrorId = (index: number) => `${errorIdPrefix}-role-${index}`;
  const { listRef, addButtonRef, focusOnAdd } = useFocusAddedRow(value.length);

  function updateRow(index: number, row: CareTeamDraftMember) {
    onChange(value.map((current, i) => (i === index ? row : current)));
  }

  return (
    <FieldSet className="gap-3">
      <div className="space-y-1">
        <FieldLegend variant={titleVariant} className="mb-0">
          {title ?? t("referral_default_care_team")}
        </FieldLegend>
        <FieldDescription>
          {description ?? t("referral_default_care_team_help")}
        </FieldDescription>
      </div>

      {value.length === 0 ? (
        <Empty className="border">
          <EmptyDescription>{t("no_care_team_members")}</EmptyDescription>
        </Empty>
      ) : (
        <div ref={listRef} role="list" className="space-y-4 sm:space-y-2">
          {value.map((row, index) => (
            <div key={index} role="listitem" className="flex items-start gap-2">
              <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-2">
                <div className="min-w-0 space-y-1">
                  <UserSelector
                    selected={row.member}
                    onChange={(user) => {
                      const takenElsewhere = value.some(
                        (other, i) =>
                          i !== index && other.member?.id === user.id,
                      );
                      if (takenElsewhere) {
                        toast.error(t("member_already_added"));
                        return;
                      }
                      updateRow(index, { ...row, member: user });
                    }}
                    facilityId={facilityId}
                    organizationId={organizationId}
                    placeholder={t("select_member")}
                    disabled={disabled}
                    dialogTitle={t("select_member")}
                    trigger={
                      <Button
                        type="button"
                        role="combobox"
                        variant="outline"
                        className="w-full justify-between font-normal"
                        aria-label={t("select_member")}
                        aria-invalid={showErrors && !row.member}
                        aria-describedby={
                          showErrors && !row.member
                            ? memberErrorId(index)
                            : undefined
                        }
                        disabled={disabled}
                      >
                        <span
                          className={cn(
                            "min-w-0 truncate",
                            !row.member && "text-muted-foreground",
                          )}
                        >
                          {row.member
                            ? formatName(row.member)
                            : t("select_member")}
                        </span>
                        <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
                      </Button>
                    }
                  />
                  {showErrors && !row.member && (
                    <FieldError id={memberErrorId(index)}>
                      {t("please_select_member")}
                    </FieldError>
                  )}
                </div>
                <div className="min-w-0 space-y-1">
                  <ValueSetSelect
                    type="button"
                    aria-label={t("select_role")}
                    aria-invalid={showErrors && !row.role}
                    aria-describedby={
                      showErrors && !row.role ? roleErrorId(index) : undefined
                    }
                    system="system-practitioner-role-code"
                    value={row.role ?? null}
                    onSelect={(role) => updateRow(index, { ...row, role })}
                    placeholder={t("select_role")}
                    disabled={disabled}
                  />
                  {showErrors && !row.role && (
                    <FieldError id={roleErrorId(index)}>
                      {t("please_select_role")}
                    </FieldError>
                  )}
                </div>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="text-muted-foreground hover:text-destructive"
                disabled={disabled}
                aria-label={
                  row.member
                    ? t("referral_remove_member", {
                        name: formatName(row.member),
                      })
                    : t("remove")
                }
                onClick={() => onChange(value.filter((_, i) => i !== index))}
              >
                <Trash2 className="size-4" />
              </Button>
            </div>
          ))}
        </div>
      )}
      <Button
        ref={addButtonRef}
        type="button"
        variant="outline"
        className="sm:self-start"
        onClick={() => {
          focusOnAdd();
          onChange([...value, {}]);
        }}
        disabled={disabled}
      >
        <Plus className="size-4" />
        {t("add_member")}
      </Button>
    </FieldSet>
  );
}
