import careConfig from "@careConfig";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Stethoscope } from "lucide-react";
import { useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { Trans, useTranslation } from "react-i18next";
import { toast } from "sonner";
import * as z from "zod";

import { navigate } from "@/lib/router/navigate";
import { cn } from "@/lib/utils";

import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import { FieldDescription, FieldLegend, FieldSet } from "@/components/ui/field";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@/components/ui/item";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";

import { TagSelectorPopover } from "@/components/Tags/TagAssignmentSheet";

import { useShortcutSubContext } from "@/context/ShortcutContext";
import FacilityOrganizationTreeSelect from "@/pages/Facility/settings/organizations/components/FacilityOrganizationTreeSelect";
import { toCareTeamMembers } from "@/types/careTeam/careTeam";
import careTeamApi from "@/types/careTeam/careTeamApi";
import {
  ENCOUNTER_CLASS_ICONS,
  ENCOUNTER_PRIORITY,
  EncounterCreate,
  EncounterRead,
  EncounterStatus,
} from "@/types/emr/encounter/encounter";
import encounterApi from "@/types/emr/encounter/encounterApi";
import { TagConfig, TagResource } from "@/types/emr/tagConfig/tagConfig";
import useTagConfigs from "@/types/emr/tagConfig/useTagConfig";
import { ScheduleEncounterDefaults } from "@/types/scheduling/schedule";
import { ShortcutBadge } from "@/Utils/keyboardShortcutComponents";
import mutate from "@/Utils/request/mutate";
import { formatName } from "@/Utils/utils";

interface Props {
  patientId: string;
  facilityId: string;
  patientName: string;
  appointment?: string;
  /** The appointment's schedule defaults: the encounter type and departments
   * are prefilled and the care team is assigned once the encounter is created.
   * If they name both an encounter type and a department, the trigger creates
   * the encounter right away instead of opening the form. If they name a
   * questionnaire, the redirect opens that form inside the new encounter. */
  scheduleDefaults?: ScheduleEncounterDefaults;
  trigger?: React.ReactNode;
  disabled?: boolean;
  onSuccess?: (encounter: EncounterRead) => void;
  disableRedirectOnSuccess?: boolean;
  redirectQueryParams?: Record<string, string | undefined>;
  defaultOpen?: boolean;
  defaultStatus?:
    | EncounterStatus.PLANNED
    | EncounterStatus.IN_PROGRESS
    | EncounterStatus.ON_HOLD;
}

export default function CreateEncounterForm({
  patientId,
  facilityId,
  patientName,
  appointment,
  scheduleDefaults,
  trigger,
  disabled = false,
  onSuccess,
  disableRedirectOnSuccess = false,
  redirectQueryParams,
  defaultOpen = false,
  defaultStatus = EncounterStatus.PLANNED,
}: Props) {
  const [isOpen, setIsOpen] = useState(defaultOpen);
  // `isPending` reaches the next render a tick late, so a fast double click
  // would create two encounters without a synchronous guard. It stays set
  // after success: the appointment then has its encounter.
  const creatingFromScheduleRef = useRef(false);
  const queryClient = useQueryClient();
  const { t } = useTranslation();
  useShortcutSubContext();
  const defaultOrganizations = scheduleDefaults?.organizations ?? [];
  const defaultCareTeam = scheduleDefaults?.care_team ?? [];
  const scheduleQuestionnaireId = scheduleDefaults?.questionnaire_id;
  // Fall back to the deployment default if this deployment doesn't offer the
  // schedule's encounter type.
  const scheduleEncounterType = scheduleDefaults?.encounter_type;
  const defaultEncounterClass =
    scheduleEncounterType &&
    careConfig.encounterClasses.includes(scheduleEncounterType)
      ? scheduleEncounterType
      : careConfig.defaultEncounterType;
  // The schedule supplies every value the form would ask for, so skip it.
  const createsFromSchedule =
    !!scheduleEncounterType &&
    defaultEncounterClass === scheduleEncounterType &&
    defaultOrganizations.length > 0;

  const encounterFormSchema = z
    .object({
      status: z.enum([
        EncounterStatus.PLANNED,
        EncounterStatus.IN_PROGRESS,
        EncounterStatus.ON_HOLD,
      ] as const),
      encounter_class: z.enum(careConfig.encounterClasses),
      priority: z.enum(ENCOUNTER_PRIORITY),
      organizations: z.array(z.string()).min(1, {
        message: t("at_least_one_department_is_required"),
      }),
      start_date: z.string(),
      tags: z.array(z.string()),
    })
    .refine(
      (data) => {
        if (
          data.status !== EncounterStatus.PLANNED &&
          new Date(data.start_date) > new Date()
        ) {
          return false;
        }
        return true;
      },
      {
        message: t("encounter_future_date_restriction"),
        path: ["start_date"],
      },
    );

  const form = useForm({
    resolver: zodResolver(encounterFormSchema),
    defaultValues: {
      status: defaultStatus,
      encounter_class: defaultEncounterClass,
      priority: "routine",
      organizations: defaultOrganizations.map(({ id }) => id),
      start_date: new Date().toISOString(),
      tags: [],
    },
  });

  // Re-read the schedule's defaults on every reset: the appointment may have
  // been refetched with different defaults since the form mounted.
  const resetForm = () =>
    form.reset({
      ...form.formState.defaultValues,
      encounter_class: defaultEncounterClass,
      organizations: defaultOrganizations.map(({ id }) => id),
    });

  const selectedStatus = form.watch("status");

  const tagIds = form.watch("tags");
  const tagQueries = useTagConfigs({ ids: tagIds, facilityId });
  const selectedTags = tagQueries
    .map((query) => query.data)
    .filter(Boolean) as TagConfig[];

  const { mutate: createEncounter, isPending } = useMutation({
    mutationFn: async (request: EncounterCreate) => {
      const encounter = await mutate(encounterApi.create)(request);
      if (defaultCareTeam.length) {
        // The encounter already exists, so a failure here must not block the
        // redirect; tell the user the care team still needs to be added.
        await mutate(careTeamApi.setCareTeam, {
          pathParams: { encounterId: encounter.id },
        })({ members: toCareTeamMembers(defaultCareTeam) }).catch(() =>
          toast.error(t("encounter_schedule_care_team_failed")),
        );
      }
      return encounter;
    },
    onSuccess: (data: EncounterRead) => {
      toast.success(t("encounter_created"));
      setIsOpen(false);
      resetForm();
      queryClient.invalidateQueries({ queryKey: ["encounters", patientId] });
      onSuccess?.(data);
      if (disableRedirectOnSuccess) return;
      // Open the schedule's form directly so the clinician starts charting
      // without another click. Referral flows need the encounter page, so
      // they keep it.
      if (scheduleQuestionnaireId && !redirectQueryParams) {
        navigate({
          to: "/facility/$facilityId/patient/$patientId/encounter/$encounterId/questionnaire/$questionnaireId",
          params: {
            facilityId,
            patientId,
            encounterId: data.id,
            questionnaireId: scheduleQuestionnaireId,
          },
        });
        return;
      }
      navigate({
        to: "/facility/$facilityId/patient/$patientId/encounter/$encounterId/$tab",
        params: {
          facilityId,
          patientId,
          encounterId: data.id,
          tab: "updates",
        },
        search: redirectQueryParams,
      });
    },
  });

  const toEncounterRequest = (
    data: z.infer<typeof encounterFormSchema>,
  ): EncounterCreate => ({
    ...data,
    patient: patientId,
    facility: facilityId,
    period: {
      start: data.start_date,
    },
    tags: data.tags.map((tag) => ({ tag })),
    appointment: appointment,
  });

  function onSubmit(data: z.infer<typeof encounterFormSchema>) {
    createEncounter(toEncounterRequest(data));
  }

  function createFromSchedule() {
    if (creatingFromScheduleRef.current) return;
    creatingFromScheduleRef.current = true;
    createEncounter(
      toEncounterRequest({
        status: defaultStatus,
        encounter_class: defaultEncounterClass,
        priority: "routine",
        organizations: defaultOrganizations.map(({ id }) => id),
        start_date: new Date().toISOString(),
        tags: [],
      }),
      {
        // Open the prefilled form so the user can fix what the server rejected.
        onError: () => {
          creatingFromScheduleRef.current = false;
          resetForm();
          setIsOpen(true);
        },
      },
    );
  }

  return (
    <Sheet
      open={isOpen}
      onOpenChange={(open) => {
        if (open && createsFromSchedule) {
          createFromSchedule();
          return;
        }
        setIsOpen(open);
        resetForm();
      }}
    >
      <SheetTrigger asChild disabled={disabled || isPending}>
        {trigger || (
          <Button
            variant="secondary"
            className="justify-start w-full text-lg h-14"
          >
            <Stethoscope className="mr-4 size-6" />
            {t("create_encounter")}
          </Button>
        )}
      </SheetTrigger>
      <SheetContent size="md" className="overflow-hidden">
        <SheetHeader>
          <SheetTitle>{t("initiate_encounter")}</SheetTitle>
          <SheetDescription>
            <Trans
              i18nKey="begin_clinical_encounter"
              values={{ patientName }}
              components={{
                strong: <strong className="font-semibold text-gray-950" />,
              }}
            />
          </SheetDescription>
        </SheetHeader>
        <Form {...form}>
          <form
            onSubmit={form.handleSubmit(onSubmit)}
            className="flex min-h-0 flex-1 flex-col"
          >
            <SheetBody>
              <div className="space-y-5">
                <FormField
                  control={form.control}
                  name="start_date"
                  render={({ field }) => {
                    const date = field.value
                      ? new Date(field.value)
                      : new Date();
                    return (
                      <FormItem>
                        <FormLabel>{t("date_and_time")}</FormLabel>
                        <div className="flex flex-col gap-2 md:flex-row ">
                          <DatePicker
                            date={date}
                            disabled={(date) =>
                              selectedStatus !== EncounterStatus.PLANNED &&
                              date > new Date()
                            }
                            onChange={(newDate) => {
                              if (!newDate) return;
                              const updatedDate = new Date(newDate);
                              updatedDate.setHours(date.getHours());
                              updatedDate.setMinutes(date.getMinutes());
                              field.onChange(updatedDate.toISOString());
                            }}
                            className="text-sm border-gray-400 shadow-sm"
                          />
                          <Input
                            type="time"
                            className="text-sm border-gray-400 shadow-sm sm:py-px"
                            value={date.toLocaleTimeString([], {
                              hour: "2-digit",
                              minute: "2-digit",
                              hour12: false,
                            })}
                            onChange={(e) => {
                              const [hours, minutes] = e.target.value
                                .split(":")
                                .map(Number);
                              if (isNaN(hours) || isNaN(minutes)) return;
                              const updatedDate = new Date(date);
                              updatedDate.setHours(hours);
                              updatedDate.setMinutes(minutes);
                              field.onChange(updatedDate.toISOString());
                            }}
                          />
                        </div>
                        <FormMessage />
                      </FormItem>
                    );
                  }}
                />
                <FormField
                  control={form.control}
                  name="encounter_class"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t("type_of_encounter")}</FormLabel>
                      <div className="grid grid-cols-2 gap-3">
                        {careConfig.encounterClasses.map((value) => {
                          const Icon = ENCOUNTER_CLASS_ICONS[value];
                          return (
                            <Button
                              key={value}
                              type="button"
                              aria-pressed={field.value === value}
                              className={cn(
                                "h-auto min-h-24 w-full justify-center text-lg",
                                field.value === value &&
                                  "ring-2 ring-primary text-primary",
                              )}
                              variant="outline"
                              onClick={() => field.onChange(value)}
                            >
                              <div className="flex flex-col items-center text-center">
                                <Icon className="size-6" />
                                <div className="text-sm font-bold">
                                  {t(`encounter_class__${value}`)}
                                </div>
                                <div className="text-xs text-center text-gray-500 whitespace-normal wrap-break-word">
                                  {t(`encounter_class_description__${value}`)}
                                </div>
                              </div>
                            </Button>
                          );
                        })}
                      </div>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="status"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t("status")}</FormLabel>
                      <Select
                        onValueChange={field.onChange}
                        defaultValue={field.value}
                      >
                        <FormControl>
                          <SelectTrigger ref={field.ref}>
                            <SelectValue placeholder={t("select_status")} />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value={EncounterStatus.IN_PROGRESS}>
                            {t("in_progress")}
                          </SelectItem>
                          <SelectItem value={EncounterStatus.PLANNED}>
                            {t("planned")}
                          </SelectItem>
                          <SelectItem value={EncounterStatus.ON_HOLD}>
                            {t("on_hold")}
                          </SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="priority"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Priority</FormLabel>
                      <Select
                        onValueChange={field.onChange}
                        defaultValue={field.value}
                      >
                        <FormControl>
                          <SelectTrigger ref={field.ref}>
                            <SelectValue placeholder={t("select_priority")} />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {ENCOUNTER_PRIORITY.map((priority) => (
                            <SelectItem key={priority} value={priority}>
                              {t(`encounter_priority__${priority}`)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="tags"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t("tags", { count: 2 })}</FormLabel>
                      <FormControl className="mt-0">
                        <TagSelectorPopover
                          selected={selectedTags}
                          onChange={(tags) => {
                            field.onChange(tags.map((tag) => tag.id));
                          }}
                          resource={TagResource.ENCOUNTER}
                          facilityId={facilityId}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="organizations"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t("departments")}</FormLabel>
                      <FacilityOrganizationTreeSelect
                        facilityId={facilityId}
                        value={field.value}
                        onChange={(ids) => field.onChange(ids ?? [])}
                        favoriteList="encounter_departments"
                        knownOrganizations={defaultOrganizations}
                      />
                      <FormMessage />
                    </FormItem>
                  )}
                />
                {defaultCareTeam.length > 0 && (
                  <FieldSet className="gap-2">
                    <FieldLegend variant="label">{t("care_team")}</FieldLegend>
                    <FieldDescription>
                      {t("encounter_schedule_care_team_help")}
                    </FieldDescription>
                    <ItemGroup>
                      {defaultCareTeam.map(({ member, role }) => (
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
                        </Item>
                      ))}
                    </ItemGroup>
                  </FieldSet>
                )}
              </div>
            </SheetBody>

            <SheetFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setIsOpen(false);
                  resetForm();
                }}
              >
                {t("cancel")}
                <ShortcutBadge actionId="cancel-action" />
              </Button>
              <Button
                type="submit"
                disabled={isPending || !form.watch("organizations").length}
              >
                {isPending ? t("creating") : t("create_encounter")}
                <ShortcutBadge actionId="submit-action" variant="primary" />
              </Button>
            </SheetFooter>
          </form>
        </Form>
      </SheetContent>
    </Sheet>
  );
}
