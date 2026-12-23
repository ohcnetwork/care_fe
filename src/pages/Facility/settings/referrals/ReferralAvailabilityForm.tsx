import { Spinner } from "@/components/ui/spinner";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Building2, Network, Trash2 } from "lucide-react";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import {
  Field,
  FieldContent,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
  FieldTitle,
} from "@/components/ui/field";
import { Form, FormField, FormItem } from "@/components/ui/form";
import { Frame, FramePanel } from "@/components/ui/frame";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SheetBody, SheetFooter } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";

import mutate from "@/Utils/request/mutate";
import { CareTeamResponse } from "@/types/careTeam/careTeam";
import {
  ReferralAvailabilityCreate,
  ReferralAvailabilityRetrieve,
  ReferralAvailabilityUpdate,
} from "@/types/emr/referral/referral";
import { referralAvailabilityApi } from "@/types/emr/referral/referralApi";
import { FacilityOrganizationRead } from "@/types/facilityOrganization/facilityOrganization";

import FacilityOrganizationTreeSelect from "@/pages/Facility/settings/organizations/components/FacilityOrganizationTreeSelect";

import { ReferralAvailabilityField } from "./ReferralAvailabilityField";
import { ReferralDefaultCareTeam } from "./ReferralDefaultCareTeam";
import {
  QuestionnaireMappingSelection,
  ReferralQuestionnaireMappings,
} from "./ReferralQuestionnaireMappings";

export interface ReferralAvailabilityScope {
  facilityId?: string;
  entityType: "facility" | "internal_organization" | "external_organization";
  entityId: string;
}

type DestinationLevel = "facility" | "department";

const DESTINATION_LEVELS = [
  { value: "facility", label: "facility", icon: Building2 },
  { value: "department", label: "department", icon: Network },
] as const;

interface Props {
  scope: ReferralAvailabilityScope;
  /** The department `scope` names, so the picker shows its name without a request. */
  department?: FacilityOrganizationRead;
  availability?: ReferralAvailabilityRetrieve;
  onSaved: () => void;
  onCancel: () => void;
  onDelete?: () => void;
}

export function ReferralAvailabilityForm({
  scope,
  department,
  availability,
  onSaved,
  onCancel,
  onDelete,
}: Props) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [careTeam, setCareTeam] = useState<CareTeamResponse[]>(
    availability?.care_team ?? [],
  );
  const [questionnaires, setQuestionnaires] = useState<
    QuestionnaireMappingSelection[]
  >(availability?.questionnaires ?? []);
  const [formError, setFormError] = useState<string>();
  const serializeCareTeam = (members: CareTeamResponse[]) =>
    members.map(({ member, role }) => ({ user_id: member.id, role }));
  const serializeQuestionnaires = (forms: QuestionnaireMappingSelection[]) =>
    forms.map(({ id, questionnaire_type }) => ({
      questionnaire: id,
      questionnaire_type,
    }));
  const careTeamChanged =
    JSON.stringify(serializeCareTeam(careTeam)) !==
    JSON.stringify(serializeCareTeam(availability?.care_team ?? []));
  const questionnairesChanged =
    JSON.stringify(serializeQuestionnaires(questionnaires)) !==
    JSON.stringify(serializeQuestionnaires(availability?.questionnaires ?? []));
  // A facility's destinations can go to the facility or to one of its
  // departments. An organization's destinations have no such choice.
  const facilityId = scope.facilityId;
  const canChooseLevel =
    !!facilityId && scope.entityType !== "external_organization";
  const initialEntityType = availability?.entity_type ?? scope.entityType;
  const schema = z
    .object({
      name: z.string().trim().min(1, t("field_required")).max(255),
      description: z.string(),
      status: z.enum(["draft", "active", "inactive"]),
      referral_type: z.enum(["consultation", "lab"]),
      is_public: z.boolean(),
      destination_level: z.enum(["facility", "department"]),
      department: z.string(),
    })
    .superRefine((data, ctx) => {
      if (
        canChooseLevel &&
        data.destination_level === "department" &&
        !data.department
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["department"],
          message: t("referral_department_required"),
        });
      }
    });
  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      name: availability?.name ?? "",
      description: availability?.description ?? "",
      status: availability?.status ?? "draft",
      referral_type: availability?.referral_type ?? "consultation",
      is_public: availability?.is_public ?? false,
      destination_level: (initialEntityType === "internal_organization"
        ? "department"
        : "facility") as DestinationLevel,
      department:
        availability?.internal_organization ??
        (scope.entityType === "internal_organization" ? scope.entityId : ""),
    },
  });
  const destinationLevel = useWatch({
    control: form.control,
    name: "destination_level",
  });
  const departmentId = useWatch({ control: form.control, name: "department" });
  const isDepartment = canChooseLevel && destinationLevel === "department";

  const { mutate: save, isPending } = useMutation({
    mutationFn: async (data: z.infer<typeof schema>) => {
      const payload: ReferralAvailabilityUpdate = {
        name: data.name,
        description: data.description,
        status: data.status,
        is_public: data.is_public,
        // Unchanged relationships may contain retired forms or former staff.
        // Preserve them when editing the destination's other settings.
        ...(!availability || careTeamChanged
          ? { care_team: serializeCareTeam(careTeam) }
          : {}),
        ...(!availability || questionnairesChanged
          ? { questionnaires: serializeQuestionnaires(questionnaires) }
          : {}),
      };
      if (availability) {
        return mutate(referralAvailabilityApi.update, {
          pathParams: { availabilityId: availability.id },
        })(payload);
      }
      const entityType = !canChooseLevel
        ? scope.entityType
        : data.destination_level === "department"
          ? "internal_organization"
          : "facility";
      const createPayload: ReferralAvailabilityCreate = {
        name: data.name,
        description: data.description,
        status: data.status,
        referral_type: data.referral_type,
        is_public: data.is_public,
        care_team: payload.care_team ?? [],
        questionnaires: payload.questionnaires ?? [],
        entity_type: entityType,
        facility: scope.facilityId,
        ...(entityType === "internal_organization"
          ? { internal_organization: data.department }
          : {}),
        ...(entityType === "external_organization"
          ? { external_organization: scope.entityId }
          : {}),
      };
      return mutate(referralAvailabilityApi.create)(createPayload);
    },
    onSuccess: (saved) => {
      queryClient.setQueryData(["referral-availability", saved.id], saved);
      queryClient.invalidateQueries({
        queryKey: ["referral-availability-config"],
      });
      queryClient.invalidateQueries({ queryKey: ["referral-availabilities"] });
      queryClient.invalidateQueries({ queryKey: ["referral-availability"] });
      toast.success(
        t(
          availability
            ? "referral_availability_updated"
            : "referral_availability_created",
        ),
      );
      onSaved();
    },
    onError: () => setFormError(t("referral_availability_save_error")),
  });

  function onSubmit(data: z.infer<typeof schema>) {
    setFormError(undefined);
    if (
      (!availability || questionnairesChanged) &&
      questionnaires.some((form) => form.status !== "active")
    ) {
      setFormError(t("referral_remove_inactive_forms"));
      return;
    }
    if (
      data.status === "active" &&
      (!availability ||
        availability.status !== "active" ||
        questionnairesChanged) &&
      !questionnaires.some(
        (form) =>
          form.questionnaire_type === "request" && form.status === "active",
      )
    ) {
      setFormError(t("referral_active_request_required"));
      return;
    }
    save(data);
  }

  return (
    <Form {...form}>
      <form
        onSubmit={form.handleSubmit(onSubmit)}
        className="flex min-h-0 flex-1 flex-col"
        data-cy="referral-availability-form"
      >
        <SheetBody>
          <FieldSet disabled={isPending} className="gap-0">
            <Frame stacked>
              <FramePanel>
                <FieldGroup>
                  <FormField
                    control={form.control}
                    name="name"
                    render={({ field }) => (
                      <FormItem>
                        <ReferralAvailabilityField label={t("name")} required>
                          <Input {...field} maxLength={255} autoFocus />
                        </ReferralAvailabilityField>
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="description"
                    render={({ field }) => (
                      <FormItem>
                        <ReferralAvailabilityField label={t("description")}>
                          <Textarea {...field} rows={3} />
                        </ReferralAvailabilityField>
                      </FormItem>
                    )}
                  />
                  {canChooseLevel && (
                    <FormField
                      control={form.control}
                      name="destination_level"
                      render={({ field }) => (
                        <FormItem>
                          <FieldSet>
                            <FieldLegend variant="label">
                              {t("referral_destination_level")}
                            </FieldLegend>
                            <RadioGroup
                              value={field.value}
                              onValueChange={(value: DestinationLevel) => {
                                field.onChange(value);
                                form.clearErrors("department");
                                // Members picked for one level don't carry over.
                                setCareTeam([]);
                              }}
                              disabled={!!availability || isPending}
                              className="sm:grid-cols-2"
                            >
                              {DESTINATION_LEVELS.map(
                                ({ value, label, icon: Icon }) => (
                                  <FieldLabel
                                    key={value}
                                    htmlFor={`referral-destination-${value}`}
                                  >
                                    <Field
                                      orientation="horizontal"
                                      data-disabled={!!availability}
                                    >
                                      <Icon
                                        className="size-4 shrink-0 text-muted-foreground"
                                        aria-hidden="true"
                                      />
                                      <FieldContent>
                                        <FieldTitle>{t(label)}</FieldTitle>
                                      </FieldContent>
                                      <RadioGroupItem
                                        value={value}
                                        id={`referral-destination-${value}`}
                                      />
                                    </Field>
                                  </FieldLabel>
                                ),
                              )}
                            </RadioGroup>
                          </FieldSet>
                        </FormItem>
                      )}
                    />
                  )}
                  {isDepartment && facilityId && (
                    <FormField
                      control={form.control}
                      name="department"
                      render={({ field, fieldState }) => (
                        <FormItem>
                          <FieldSet
                            className="gap-0"
                            disabled={!!availability || isPending}
                            data-invalid={!!fieldState.error}
                          >
                            <FieldLegend variant="label">
                              {t("department")}
                            </FieldLegend>
                            <FacilityOrganizationTreeSelect
                              facilityId={facilityId}
                              singleSelection
                              optional
                              value={field.value ? [field.value] : []}
                              knownOrganizations={
                                department ? [department] : undefined
                              }
                              onChange={(ids) => {
                                const next = ids?.[0] ?? "";
                                // A department's care team comes from its own members.
                                if (next !== field.value) setCareTeam([]);
                                field.onChange(next);
                                form.clearErrors("department");
                              }}
                            />
                            <FieldError
                              className="mt-2"
                              errors={[fieldState.error]}
                            />
                          </FieldSet>
                        </FormItem>
                      )}
                    />
                  )}
                  <div className="grid gap-4 sm:grid-cols-2">
                    <FormField
                      control={form.control}
                      name="referral_type"
                      render={({ field }) => (
                        <FormItem>
                          <Select
                            value={field.value}
                            onValueChange={field.onChange}
                            disabled={!!availability || isPending}
                          >
                            <ReferralAvailabilityField
                              label={t("referral_type")}
                            >
                              <SelectTrigger>
                                <SelectValue />
                              </SelectTrigger>
                            </ReferralAvailabilityField>
                            <SelectContent>
                              <SelectItem value="consultation">
                                {t("referral_type_consultation")}
                              </SelectItem>
                              <SelectItem value="lab">
                                {t("referral_type_lab")}
                              </SelectItem>
                            </SelectContent>
                          </Select>
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="status"
                      render={({ field }) => (
                        <FormItem>
                          <Select
                            value={field.value}
                            onValueChange={field.onChange}
                            disabled={isPending}
                          >
                            <ReferralAvailabilityField label={t("status")}>
                              <SelectTrigger>
                                <SelectValue />
                              </SelectTrigger>
                            </ReferralAvailabilityField>
                            <SelectContent>
                              {(["draft", "active", "inactive"] as const).map(
                                (status) => (
                                  <SelectItem key={status} value={status}>
                                    {t(status)}
                                  </SelectItem>
                                ),
                              )}
                            </SelectContent>
                          </Select>
                        </FormItem>
                      )}
                    />
                  </div>
                  <FormField
                    control={form.control}
                    name="is_public"
                    render={({ field }) => (
                      <FormItem>
                        <ReferralAvailabilityField
                          orientation="horizontal"
                          label={t("referral_public_availability")}
                          description={t("referral_public_availability_help")}
                        >
                          <Switch
                            checked={field.value}
                            onCheckedChange={field.onChange}
                            disabled={isPending}
                          />
                        </ReferralAvailabilityField>
                      </FormItem>
                    )}
                  />
                </FieldGroup>
              </FramePanel>
              <FramePanel>
                <ReferralQuestionnaireMappings
                  facilityId={scope.facilityId}
                  value={questionnaires}
                  onChange={setQuestionnaires}
                  disabled={isPending}
                />
              </FramePanel>
              <FramePanel>
                <ReferralDefaultCareTeam
                  // Starts afresh per department, dropping a half-picked member.
                  key={isDepartment ? departmentId : "facility"}
                  facilityId={scope.facilityId}
                  organizationId={
                    isDepartment ? departmentId || undefined : undefined
                  }
                  value={careTeam}
                  onChange={setCareTeam}
                  disabled={isPending || (isDepartment && !departmentId)}
                  description={
                    isDepartment && !departmentId
                      ? t("referral_care_team_select_department")
                      : undefined
                  }
                />
              </FramePanel>
              {formError && (
                <div className="p-4">
                  <FieldError>{formError}</FieldError>
                </div>
              )}
            </Frame>
          </FieldSet>
        </SheetBody>

        <SheetFooter>
          {availability && onDelete && (
            <Button
              type="button"
              variant="destructive"
              className="sm:mr-auto"
              onClick={onDelete}
              disabled={isPending}
            >
              <Trash2 className="size-4" />
              {t("referral_delete_availability")}
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            onClick={onCancel}
            disabled={isPending}
          >
            {t("cancel")}
          </Button>
          <Button type="submit" disabled={isPending}>
            {isPending && <Spinner className="size-4 animate-spin" />}
            {t(availability ? "save_changes" : "referral_create_availability")}
          </Button>
        </SheetFooter>
      </form>
    </Form>
  );
}
