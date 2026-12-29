import careConfig from "@careConfig";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { isBefore, startOfToday } from "date-fns";
import { AlertCircle, ChevronRight, ExternalLink, Plus } from "lucide-react";
import { Fragment, useId, useMemo, useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import * as z from "zod";

import { navigate } from "@/lib/router/navigate";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  FieldTitle,
} from "@/components/ui/field";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormMessage,
} from "@/components/ui/form";
import { numberFormatter } from "@/components/ui/monetary-display";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import RadioInput from "@/components/ui/RadioInput";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Muted } from "@/components/ui/typography";

import { DateTimeInput } from "@/components/Common/DateTimeInput";
import { AdmissionAccountOption } from "@/components/Encounter/AdmissionAccountOption";
import { AdmissionAccountSummary } from "@/components/Encounter/AdmissionAccountSummary";
import { AdmissionBedSheet } from "@/components/Encounter/AdmissionBedSheet";
import { AdmissionCareTeam } from "@/components/Encounter/AdmissionCareTeam";
import { AdmissionPanel } from "@/components/Encounter/AdmissionPanel";
import { AdmissionRow } from "@/components/Encounter/AdmissionRow";
import {
  createLocationAssociationRequest,
  createLocationUpdateOperationalStatusRequest,
} from "@/components/Location/utils/locationHelpers";
import { TagSelectorPopover } from "@/components/Tags/TagAssignmentSheet";

import {
  ExtensionEntityType,
  getCombinedExtensionProps,
  NamespacedExtensionData,
  useEntityExtensions,
  useExtensionSchemas,
} from "@/hooks/useExtensions";
import { useNavigationBlocker } from "@/hooks/useNavigationBlocker";

import FacilityOrganizationTreeSelect, {
  useDefaultOrganizations,
} from "@/pages/Facility/settings/organizations/components/FacilityOrganizationTreeSelect";
import {
  AccountBase,
  AccountBillingStatus,
  AccountCreate,
  AccountRead,
  AccountStatus,
  AccountUpdate,
} from "@/types/billing/account/Account";
import accountApi from "@/types/billing/account/accountApi";
import { CareTeamResponse, toCareTeamMembers } from "@/types/careTeam/careTeam";
import careTeamApi from "@/types/careTeam/careTeamApi";
import {
  ENCOUNTER_ADMIT_SOURCE,
  ENCOUNTER_CLASS_ICONS,
  ENCOUNTER_DIET_PREFERENCE,
  ENCOUNTER_PRIORITY,
  EncounterClass,
  EncounterCreate,
  EncounterRead,
  EncounterStatus,
} from "@/types/emr/encounter/encounter";
import encounterApi from "@/types/emr/encounter/encounterApi";
import { TagConfig, TagResource } from "@/types/emr/tagConfig/tagConfig";
import { FacilityOrganizationRead } from "@/types/facilityOrganization/facilityOrganization";
import { LocationRead } from "@/types/location/location";
import dayjs from "@/Utils/dayjs";
import { add, isPositive, roundWhole, toNumber } from "@/Utils/decimal";
import { BatchRequestObject, useBatchRequest } from "@/Utils/request/batch";
import query from "@/Utils/request/query";
import { ExtensionContexts } from "@/Utils/schema/types";

export const ADMISSION_ENCOUNTER_CLASSES = (
  ["imp", "obsenc"] as const satisfies EncounterClass[]
).filter((value) => careConfig.encounterClasses.includes(value));

/** Account choices besides linking one of the patient's open accounts (whose
 * id is then the value). System default makes no account change: the backend
 * charges the open account, or creates one with the first charge. */
const CREATE_ACCOUNT = "create";
const SYSTEM_DEFAULT_ACCOUNT = "default";

/** Billing statuses of accounts whose care ended but that may still be due. */
const UNSETTLED_BILLING_STATUSES = [
  AccountBillingStatus.carecomplete_notbilled,
  AccountBillingStatus.billing,
];

const toAccountUpdate = (
  account: AccountBase,
  patientId: string,
): AccountUpdate => ({
  id: account.id,
  name: account.name,
  description: account.description,
  status: account.status,
  billing_status: account.billing_status,
  service_period: account.service_period,
  patient: patientId,
  extensions: account.extensions,
});

/** A location's parents, from the top down. */
const locationAncestors = (location: LocationRead) => {
  const ancestors: LocationRead[] = [];
  for (let parent = location.parent; parent?.id; parent = parent.parent) {
    ancestors.unshift(parent);
  }
  return ancestors;
};

const formatAmount = (amount: string) =>
  numberFormatter.format(toNumber(amount));

interface Props {
  patientId: string;
  facilityId: string;
  patientName: string;
  canCreateAccount: boolean;
  canUpdateAccount: boolean;
  onCancel: () => void;
}

export function AdmissionForm({
  patientId,
  facilityId,
  patientName,
  canCreateAccount,
  canUpdateAccount,
  onCancel,
}: Props) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const { getExtensions, isLoading: isExtensionsLoading } =
    useExtensionSchemas();
  const ext = useMemo(
    () =>
      getCombinedExtensionProps(
        getExtensions(ExtensionEntityType.encounter, "write"),
        ExtensionContexts.admission_form,
      ),
    [getExtensions],
  );

  const admissionFormSchema = z.object({
    encounter_class: z.enum(["imp", "obsenc"]),
    admitted_at: z
      .string()
      .min(1, { message: t("field_required") })
      .refine((value) => !dayjs(value).isAfter(dayjs()), {
        message: t("date_cannot_be_future"),
      }),
    priority: z.enum(ENCOUNTER_PRIORITY),
    admit_source: z.enum(ENCOUNTER_ADMIT_SOURCE).optional(),
    re_admission: z.boolean(),
    // Ids, as a parent ticked in a search result has no record of its own.
    organizations: z.array(z.string()).min(1, {
      message: t("at_least_one_department_is_required"),
    }),
    care_team: z.array(z.custom<CareTeamResponse>()),
    bed: z.custom<LocationRead>().nullable(),
    diet_preference: z.enum(ENCOUNTER_DIET_PREFERENCE).optional(),
    tags: z.array(z.custom<TagConfig>()),
    account: z.string().min(1, { message: t("admission_account_required") }),
    extensions: ext.validation.optional(),
  });
  type AdmissionFormValues = z.infer<typeof admissionFormSchema>;

  const form = useForm<AdmissionFormValues>({
    resolver: zodResolver(admissionFormSchema),
    defaultValues: {
      encounter_class: ADMISSION_ENCOUNTER_CLASSES[0] ?? "imp",
      admitted_at: new Date().toISOString(),
      priority: "routine",
      admit_source: undefined,
      re_admission: false,
      organizations: [],
      care_team: [],
      bed: null,
      diet_preference: undefined,
      tags: [],
      account: "",
      extensions: ext.defaults,
    },
  });

  const extensions = useEntityExtensions({
    entityType: ExtensionEntityType.encounter,
    schemaType: "write",
    context: ExtensionContexts.admission_form,
    form,
  });

  // Records of the departments seen so far, for the chosen ones' names.
  const [departmentRecords, setDepartmentRecords] = useState<
    FacilityOrganizationRead[]
  >([]);
  // Set once the user picks or removes a department.
  const hasChangedDepartments = useRef(false);
  // The user's preferred departments are the form's default value (not a
  // change), so leaving an untouched form doesn't ask first. They arrive
  // after a request, so a choice the user made meanwhile wins.
  useDefaultOrganizations(facilityId, "encounter_departments", (defaults) => {
    if (hasChangedDepartments.current) return;
    setDepartmentRecords(defaults);
    form.resetField("organizations", {
      defaultValue: defaults.map(({ id }) => id),
    });
  });
  const departmentIds = useWatch({
    control: form.control,
    name: "organizations",
  });
  const departments = departmentRecords.filter(({ id }) =>
    departmentIds.includes(id),
  );

  // The backend allows one active and open account per patient in a facility,
  // so this is usually zero or one account.
  const {
    data: accountsResponse,
    isLoading: isLoadingAccounts,
    isError: hasAccountsError,
    refetch: refetchAccounts,
  } = useQuery({
    queryKey: ["admission-accounts", facilityId, patientId],
    queryFn: query(accountApi.listAccount, {
      pathParams: { facilityId },
      queryParams: {
        patient: patientId,
        status: AccountStatus.active,
        billing_status: AccountBillingStatus.open,
        limit: 100,
      },
    }),
  });
  // The list returns the read spec, with totals, despite its declared type.
  const openAccounts = (accountsResponse?.results ?? []) as AccountRead[];

  // Dues left on the patient's earlier accounts, for the admission desk.
  const { data: patientAccounts } = useQuery({
    queryKey: ["admission-accounts", facilityId, patientId, "all"],
    queryFn: query(accountApi.listAccount, {
      pathParams: { facilityId },
      queryParams: { patient: patientId, limit: 100 },
    }),
  });
  const accountsWithDues = (
    (patientAccounts?.results ?? []) as AccountRead[]
  ).filter(
    (account) =>
      account.status !== AccountStatus.entered_in_error &&
      UNSETTLED_BILLING_STATUSES.includes(account.billing_status) &&
      isPositive(roundWhole(account.total_balance)),
  );
  const earlierDues = add(
    0,
    ...accountsWithDues.map(({ total_balance }) => total_balance),
  ).toString();

  // Opening a new account closes the open ones: the backend allows only one.
  const mustCloseAccounts = openAccounts.length > 0;
  const openAccountsWithDues = openAccounts.filter((account) =>
    isPositive(roundWhole(account.total_balance)),
  );
  // Those dues stay on the open accounts that a new account closes.
  const openAccountDues = openAccountsWithDues.length > 0 && (
    <ul className="mt-2 space-y-1 text-xs text-destructive">
      {openAccountsWithDues.map((account) => (
        <li key={account.id}>
          {t("admission_open_account_due", {
            amount: formatAmount(account.total_balance),
            account: account.name,
          })}
        </li>
      ))}
    </ul>
  );
  const canLinkAccount = canUpdateAccount;
  const canCreateNewAccount =
    canCreateAccount && (!mustCloseAccounts || canUpdateAccount);
  const hasDisabledAccountChoice =
    (openAccounts.length > 0 && !canLinkAccount) || !canCreateNewAccount;
  const permissionReasonId = useId();

  const { mutateAsync: sendBatch } = useBatchRequest({});

  const { mutate: admit, isPending } = useMutation({
    mutationFn: async (values: AdmissionFormValues) => {
      // The encounter, its bed and a new account all start at admission.
      const admittedAt = values.admitted_at;
      const linkedAccount = openAccounts.find(
        (account) => account.id === values.account,
      );

      // A batch cannot pass the new encounter's id to its later requests. So
      // the first batch does what needs no id (atomically), and the second
      // one what needs the encounter.
      const firstBatch: BatchRequestObject[] = [];
      if (values.account === CREATE_ACCOUNT) {
        for (const account of openAccounts) {
          firstBatch.push({
            api: accountApi.updateAccount,
            pathParams: { facilityId, accountId: account.id },
            referenceId: `close-account-${account.id}`,
            body: {
              ...toAccountUpdate(account, patientId),
              billing_status: AccountBillingStatus.carecomplete_notbilled,
              // Its care ends where this admission begins, so a backdated
              // admission doesn't overlap the two accounts; never before the
              // account's own start.
              service_period: {
                ...account.service_period,
                end:
                  account.service_period.start &&
                  dayjs(account.service_period.start).isAfter(admittedAt)
                    ? account.service_period.start
                    : admittedAt,
              },
            } satisfies AccountUpdate,
          });
        }
      }
      if (values.account === CREATE_ACCOUNT) {
        firstBatch.push({
          api: accountApi.createAccount,
          pathParams: { facilityId },
          referenceId: "create-account",
          body: {
            name: `${patientName} ${dayjs(admittedAt).format("YYYY-MM-DD")}`,
            status: AccountStatus.active,
            billing_status: AccountBillingStatus.open,
            service_period: { start: admittedAt },
            patient: patientId,
            extensions: {},
          } satisfies AccountCreate,
        });
      }
      firstBatch.push({
        api: encounterApi.create,
        referenceId: "create-encounter",
        body: {
          status: EncounterStatus.IN_PROGRESS,
          encounter_class: values.encounter_class,
          priority: values.priority,
          hospitalization: {
            re_admission: values.re_admission,
            admit_source: values.admit_source,
            diet_preference: values.diet_preference,
          },
          organizations: values.organizations,
          tags: values.tags.map(({ id }) => ({ tag: id })),
          patient: patientId,
          facility: facilityId,
          period: { start: admittedAt },
          extensions: extensions.prepareForSubmit(
            values.extensions as NamespacedExtensionData | undefined,
          ),
        } satisfies EncounterCreate,
      });

      const { results } = await sendBatch(firstBatch);
      const encounter = results.find(
        (result) => result.reference_id === "create-encounter",
      )?.data as EncounterRead;
      const createdAccount = results.find(
        (result) => result.reference_id === "create-account",
      )?.data as AccountRead | undefined;

      const secondBatch: BatchRequestObject[] = [];
      if (values.bed) {
        secondBatch.push(
          createLocationAssociationRequest(
            values.bed.id,
            { start: new Date(admittedAt), status: "active" },
            facilityId,
            encounter.id,
          ),
          createLocationUpdateOperationalStatusRequest(
            values.bed,
            facilityId,
            "O",
          ),
        );
      }
      if (values.care_team.length) {
        secondBatch.push({
          api: careTeamApi.setCareTeam,
          pathParams: { encounterId: encounter.id },
          referenceId: "set-care-team",
          body: { members: toCareTeamMembers(values.care_team) },
        });
      }
      const accountToLink = createdAccount ?? linkedAccount;
      if (accountToLink) {
        secondBatch.push({
          api: accountApi.updateAccount,
          pathParams: { facilityId, accountId: accountToLink.id },
          referenceId: "link-account",
          body: {
            ...toAccountUpdate(accountToLink, patientId),
            primary_encounter: encounter.id,
          } satisfies AccountUpdate,
        });
      }

      // The encounter exists by now, so a failure here must not block the
      // redirect: the bed, care team and account can be fixed from there.
      let isComplete = true;
      if (secondBatch.length) {
        await sendBatch(secondBatch).catch(() => {
          isComplete = false;
          toast.error(t("admission_follow_up_failed"));
        });
      }
      return { encounter, isComplete };
    },
    onSuccess: ({ encounter, isComplete }) => {
      if (isComplete) toast.success(t("admission_created"));
      queryClient.invalidateQueries({ queryKey: ["encounters", patientId] });
      queryClient.invalidateQueries({ queryKey: ["admission-accounts"] });
      queryClient.invalidateQueries({ queryKey: ["account"] });
      navigate({
        to: "/facility/$facilityId/patient/$patientId/encounter/$encounterId/$tab",
        params: {
          facilityId,
          patientId,
          encounterId: encounter.id,
          tab: "updates",
        },
        // The encounter takes the admission's place in history, so leaving it
        // returns to patient home, not to a form that was already submitted.
        replace: true,
        ignoreBlocker: true,
      });
    },
  });

  useNavigationBlocker(form.formState.isDirty, t("unsaved_changes"));

  // No <form> element: the bed sheet renders a form of its own (the bed
  // search), and React would bubble its submit events up to this one.
  return (
    <Form {...form}>
      <div className="space-y-4">
        <AdmissionPanel title={t("admit_patient")} headingLevel={1}>
          <div className="divide-y divide-soft-border">
            <AdmissionRow title={t("type_of_encounter")}>
              <FormField
                control={form.control}
                name="encounter_class"
                render={({ field }) => (
                  <FormItem>
                    <RadioGroup
                      value={field.value}
                      onValueChange={field.onChange}
                      aria-label={t("type_of_encounter")}
                      className="grid gap-3 @md:grid-cols-2"
                    >
                      {ADMISSION_ENCOUNTER_CLASSES.map((value) => {
                        const Icon = ENCOUNTER_CLASS_ICONS[value];
                        const id = `admission-encounter-class-${value}`;
                        return (
                          <FieldLabel key={value} htmlFor={id}>
                            <Field orientation="horizontal">
                              <RadioGroupItem id={id} value={value} />
                              <FieldContent className="min-w-0">
                                <FieldTitle>
                                  {t(`encounter_class__${value}`)}
                                </FieldTitle>
                                <FieldDescription>
                                  {t(`encounter_class_description__${value}`)}
                                </FieldDescription>
                              </FieldContent>
                              <Icon
                                aria-hidden="true"
                                className="size-5 shrink-0 text-muted-foreground"
                              />
                            </Field>
                          </FieldLabel>
                        );
                      })}
                    </RadioGroup>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </AdmissionRow>

            <AdmissionRow title={t("admission_time")}>
              <FormField
                control={form.control}
                name="admitted_at"
                render={({ field }) => (
                  <FormItem>
                    <FormControl>
                      <DateTimeInput
                        aria-label={t("admission_time")}
                        value={field.value}
                        onDateChange={(value) => field.onChange(value ?? "")}
                        max={dayjs().format("YYYY-MM-DDTHH:mm")}
                        className="@md:max-w-xs"
                      />
                    </FormControl>
                    <FormMessage />
                    {isBefore(new Date(field.value), startOfToday()) && (
                      <FormDescription className="text-amber-700">
                        {t("date_in_past")}
                      </FormDescription>
                    )}
                  </FormItem>
                )}
              />
            </AdmissionRow>

            <AdmissionRow title={t("priority")}>
              <FormField
                control={form.control}
                name="priority"
                render={({ field }) => (
                  <FormItem>
                    <Select value={field.value} onValueChange={field.onChange}>
                      <FormControl>
                        <SelectTrigger
                          aria-label={t("priority")}
                          className="@md:max-w-xs"
                        >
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
                  </FormItem>
                )}
              />
            </AdmissionRow>

            <AdmissionRow title={t("admit_source")}>
              <FormField
                control={form.control}
                name="admit_source"
                render={({ field }) => (
                  <FormItem>
                    <Select
                      value={field.value ?? ""}
                      onValueChange={field.onChange}
                    >
                      <FormControl>
                        <SelectTrigger
                          aria-label={t("admit_source")}
                          className="@md:max-w-xs"
                        >
                          <SelectValue placeholder={t("select_admit_source")} />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {ENCOUNTER_ADMIT_SOURCE.map((admitSource) => (
                          <SelectItem key={admitSource} value={admitSource}>
                            {t(`encounter_admit_sources__${admitSource}`)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </FormItem>
                )}
              />
            </AdmissionRow>

            <AdmissionRow title={t("admission_is_readmission")}>
              <FormField
                control={form.control}
                name="re_admission"
                render={({ field }) => (
                  <FormItem>
                    <RadioInput
                      required
                      aria-label={t("admission_is_readmission")}
                      value={field.value ? "yes" : "no"}
                      onValueChange={(value) => field.onChange(value === "yes")}
                      options={[
                        { label: t("no"), value: "no" },
                        { label: t("yes"), value: "yes" },
                      ]}
                    />
                  </FormItem>
                )}
              />
            </AdmissionRow>

            <AdmissionRow title={t("departments_and_teams")}>
              <FormField
                control={form.control}
                name="organizations"
                render={({ field }) => (
                  <FormItem>
                    {/* The picker lists the chosen departments, with remove
                        buttons, as on the create encounter form. */}
                    <FacilityOrganizationTreeSelect
                      facilityId={facilityId}
                      value={field.value}
                      knownOrganizations={departmentRecords}
                      onChange={(ids, organizations = []) => {
                        hasChangedDepartments.current = true;
                        setDepartmentRecords((previous) => [
                          ...organizations,
                          ...previous.filter(
                            ({ id }) =>
                              !organizations.some((record) => record.id === id),
                          ),
                        ]);
                        field.onChange(ids ?? []);
                      }}
                      favoriteList="encounter_departments"
                      // The form starts with the preferred departments as its
                      // default value, so an untouched form stays unchanged.
                      noDefaultSelection
                    />
                    <FormMessage />
                  </FormItem>
                )}
              />
            </AdmissionRow>

            <AdmissionRow title={t("care_team")}>
              <FormField
                control={form.control}
                name="care_team"
                render={({ field }) => (
                  <FormItem>
                    <AdmissionCareTeam
                      facilityId={facilityId}
                      departments={departments}
                      value={field.value}
                      onChange={field.onChange}
                    />
                  </FormItem>
                )}
              />
            </AdmissionRow>

            <AdmissionRow title={t("bed")}>
              <FormField
                control={form.control}
                name="bed"
                render={({ field }) => (
                  <FormItem>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                      {field.value && (
                        <p className="flex min-w-0 flex-wrap items-center gap-1 text-sm [overflow-wrap:anywhere]">
                          {locationAncestors(field.value).map((location) => (
                            <Fragment key={location.id}>
                              <span className="text-muted-foreground">
                                {location.name}
                              </span>
                              <ChevronRight
                                aria-hidden="true"
                                className="size-3.5 shrink-0 text-muted-foreground"
                              />
                            </Fragment>
                          ))}
                          <span className="font-medium text-foreground">
                            {field.value.name}
                          </span>
                        </p>
                      )}
                      <AdmissionBedSheet
                        facilityId={facilityId}
                        value={field.value}
                        onChange={field.onChange}
                        trigger={
                          field.value ? (
                            <Button type="button" variant="outline" size="sm">
                              {t("admission_change_bed")}
                            </Button>
                          ) : (
                            // Styled like the tag picker's add button.
                            <Button
                              type="button"
                              variant="outline"
                              className="h-10 w-full justify-start gap-2 border-strong-border px-2.5 font-normal text-placeholder-foreground shadow-none!"
                            >
                              <Plus className="size-3" />
                              {t("select_bed")}
                            </Button>
                          )
                        }
                      />
                    </div>
                  </FormItem>
                )}
              />
            </AdmissionRow>

            <AdmissionRow title={t("diet_preference")}>
              <FormField
                control={form.control}
                name="diet_preference"
                render={({ field }) => (
                  <FormItem>
                    <Select
                      value={field.value ?? ""}
                      onValueChange={field.onChange}
                    >
                      <FormControl>
                        <SelectTrigger
                          aria-label={t("diet_preference")}
                          className="@md:max-w-xs"
                        >
                          <SelectValue
                            placeholder={t("select_diet_preference")}
                          />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {ENCOUNTER_DIET_PREFERENCE.map((dietPreference) => (
                          <SelectItem
                            key={dietPreference}
                            value={dietPreference}
                          >
                            {t(`encounter_diet_preference__${dietPreference}`)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </FormItem>
                )}
              />
            </AdmissionRow>

            <AdmissionRow title={t("encounter_tags")}>
              <FormField
                control={form.control}
                name="tags"
                render={({ field }) => (
                  <FormItem>
                    <FormControl>
                      <TagSelectorPopover
                        selected={field.value}
                        onChange={field.onChange}
                        resource={TagResource.ENCOUNTER}
                        facilityId={facilityId}
                      />
                    </FormControl>
                  </FormItem>
                )}
              />
            </AdmissionRow>
          </div>
        </AdmissionPanel>

        {extensions.hasFields && (
          <AdmissionPanel title={t("additional_details")}>
            {extensions.fields}
          </AdmissionPanel>
        )}

        <FormField
          control={form.control}
          name="account"
          render={({ field }) => (
            <FormItem>
              <AdmissionPanel title={t("account")}>
                {accountsWithDues.length > 0 && (
                  <Alert variant="warning">
                    <AlertCircle />
                    <AlertDescription>
                      <p>
                        {t("admission_earlier_accounts_due", {
                          amount: formatAmount(earlierDues),
                          count: accountsWithDues.length,
                        })}{" "}
                        <Link
                          to="/facility/$facilityId/billing/account"
                          params={{ facilityId }}
                          search={{
                            patient_filter: patientId,
                            patient_name: patientName,
                          }}
                          target="_blank"
                          className="font-semibold underline"
                        >
                          {t("view_accounts")}
                        </Link>
                      </p>
                    </AlertDescription>
                  </Alert>
                )}
                {isLoadingAccounts ? (
                  <Skeleton className="h-24 w-full" />
                ) : hasAccountsError ? (
                  // Without the open account, Create New Account would not
                  // close it, so the account choice waits for a retry.
                  <Alert variant="destructive">
                    <AlertCircle />
                    <AlertDescription className="flex flex-wrap items-center gap-x-3 gap-y-2">
                      {t("admission_accounts_failed")}
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        onClick={() => refetchAccounts()}
                      >
                        {t("retry")}
                      </Button>
                    </AlertDescription>
                  </Alert>
                ) : (
                  <div className="divide-y divide-soft-border">
                    {openAccounts.length > 0 && (
                      <AdmissionRow
                        title={t("admission_open_account")}
                        headingLevel={3}
                      >
                        {/* Level with the row title, which sits lower to
                            line up with a control's text. */}
                        <ul className="space-y-3 @2xl/admission-panel:pt-2.5">
                          {openAccounts.map((account) => (
                            <li key={account.id} className="space-y-1">
                              <Link
                                to="/facility/$facilityId/billing/account/$accountId"
                                params={{ facilityId, accountId: account.id }}
                                target="_blank"
                                className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground [overflow-wrap:anywhere] hover:underline"
                              >
                                {account.name}
                                <ExternalLink
                                  aria-hidden="true"
                                  className="size-3.5 shrink-0 text-muted-foreground"
                                />
                              </Link>
                              <AdmissionAccountSummary account={account} />
                            </li>
                          ))}
                        </ul>
                      </AdmissionRow>
                    )}

                    <AdmissionRow
                      title={t("admission_account_for_admission")}
                      headingLevel={3}
                    >
                      <RadioGroup
                        value={field.value}
                        onValueChange={field.onChange}
                        aria-label={t("admission_account_for_admission")}
                        className="flex flex-wrap gap-3"
                      >
                        {openAccounts.map((account) => (
                          <AdmissionAccountOption
                            key={account.id}
                            value={account.id}
                            // One open account is the usual case; with more,
                            // each choice needs its account's name.
                            title={
                              openAccounts.length > 1
                                ? account.name
                                : t("admission_use_open_account")
                            }
                            disabled={!canLinkAccount}
                            disabledReasonId={permissionReasonId}
                          />
                        ))}
                        <AdmissionAccountOption
                          value={CREATE_ACCOUNT}
                          title={t("admission_create_new_account")}
                          disabled={!canCreateNewAccount}
                          disabledReasonId={permissionReasonId}
                        />
                        <AdmissionAccountOption
                          value={SYSTEM_DEFAULT_ACCOUNT}
                          title={t("admission_system_default_account")}
                          disabled={false}
                        />
                      </RadioGroup>
                      {hasDisabledAccountChoice && (
                        <Muted id={permissionReasonId}>
                          {t("admission_account_permission_required")}
                        </Muted>
                      )}
                      {field.value === CREATE_ACCOUNT && (
                        <div>
                          <Muted>
                            {t(
                              mustCloseAccounts
                                ? "admission_create_new_account_closes_open"
                                : "admission_create_new_account_description",
                            )}
                          </Muted>
                          {openAccountDues}
                        </div>
                      )}
                      <FormMessage />
                    </AdmissionRow>
                  </div>
                )}
              </AdmissionPanel>
            </FormItem>
          )}
        />

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onCancel}>
            {t("cancel")}
          </Button>
          <Button
            type="button"
            disabled={
              isPending ||
              isLoadingAccounts ||
              hasAccountsError ||
              isExtensionsLoading
            }
            onClick={form.handleSubmit((values) => {
              // The account list can refetch after another desk closes the
              // chosen account; linking nothing would still report success.
              const isAccountGone =
                values.account !== CREATE_ACCOUNT &&
                values.account !== SYSTEM_DEFAULT_ACCOUNT &&
                !openAccounts.some(({ id }) => id === values.account);
              if (isAccountGone) {
                form.setValue("account", "");
                form.setError("account", {
                  message: t("admission_account_no_longer_open"),
                });
                return;
              }
              admit(values);
            })}
          >
            {t(isPending ? "admitting" : "admit_patient")}
          </Button>
        </div>
      </div>
    </Form>
  );
}
