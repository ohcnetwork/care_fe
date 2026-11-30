import careConfig from "@careConfig";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { AlertCircle, ExternalLink, Plus } from "lucide-react";
import { useForm, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import * as z from "zod";

import { navigate } from "@/lib/router/navigate";
import { cn } from "@/lib/utils";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { numberFormatter } from "@/components/ui/monetary-display";
import { RadioGroup } from "@/components/ui/radio-group";
import { Skeleton } from "@/components/ui/skeleton";

import { Avatar } from "@/components/Common/Avatar";
import { AdmissionAccountOption } from "@/components/Encounter/AdmissionAccountOption";
import { AdmissionAccountSummary } from "@/components/Encounter/AdmissionAccountSummary";
import { AdmissionBedSheet } from "@/components/Encounter/AdmissionBedSheet";
import { AdmissionCareTeamSheet } from "@/components/Encounter/AdmissionCareTeamSheet";
import { AdmissionDepartmentsSheet } from "@/components/Encounter/AdmissionDepartmentsSheet";
import { AdmissionPanel } from "@/components/Encounter/AdmissionPanel";
import { LocationTree } from "@/components/Location/LocationTree";
import {
  createLocationAssociationRequest,
  createLocationUpdateOperationalStatusRequest,
} from "@/components/Location/utils/locationHelpers";
import { TagSelectorPopover } from "@/components/Tags/TagAssignmentSheet";

import { useNavigationBlocker } from "@/hooks/useNavigationBlocker";

import { useDefaultOrganizations } from "@/pages/Facility/settings/organizations/components/FacilityOrganizationTreeSelect";
import {
  ACCOUNT_BILLING_STATUS_COLORS,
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
  ENCOUNTER_CLASS_ICONS,
  EncounterClass,
  EncounterCreate,
  EncounterRead,
  EncounterStatus,
} from "@/types/emr/encounter/encounter";
import encounterApi from "@/types/emr/encounter/encounterApi";
import { TagConfig, TagResource } from "@/types/emr/tagConfig/tagConfig";
import useTagConfigs from "@/types/emr/tagConfig/useTagConfig";
import { FacilityOrganizationRead } from "@/types/facilityOrganization/facilityOrganization";
import { LocationRead } from "@/types/location/location";
import dayjs from "@/Utils/dayjs";
import { add, isPositive, roundWhole, toNumber } from "@/Utils/decimal";
import { BatchRequestObject, useBatchRequest } from "@/Utils/request/batch";
import query from "@/Utils/request/query";
import { formatName } from "@/Utils/utils";

export const ADMISSION_ENCOUNTER_CLASSES = (
  ["imp", "obsenc"] as const satisfies EncounterClass[]
).filter((value) => careConfig.encounterClasses.includes(value));

/** Account choices besides linking one of the patient's open accounts (whose
 * id is then the value). Auto managed makes no account change: the backend
 * charges the open account, or creates one with the first charge. */
const CREATE_ACCOUNT = "create";
const AUTO_MANAGED_ACCOUNT = "auto";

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

const formatAmount = (amount: string) =>
  numberFormatter.format(toNumber(roundWhole(amount)));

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

  const admissionFormSchema = z.object({
    encounter_class: z.enum(["imp", "obsenc"]),
    re_admission: z.boolean(),
    organizations: z.array(z.custom<FacilityOrganizationRead>()).min(1, {
      message: t("at_least_one_department_is_required"),
    }),
    care_team: z.array(z.custom<CareTeamResponse>()),
    bed: z.custom<LocationRead>().nullable(),
    tags: z.array(z.string()),
    account: z.string().min(1, { message: t("admission_account_required") }),
  });
  type AdmissionFormValues = z.infer<typeof admissionFormSchema>;

  const form = useForm<AdmissionFormValues>({
    resolver: zodResolver(admissionFormSchema),
    defaultValues: {
      encounter_class: ADMISSION_ENCOUNTER_CLASSES[0] ?? "imp",
      re_admission: false,
      organizations: [],
      care_team: [],
      bed: null,
      tags: [],
      account: "",
    },
  });

  // The department picker is in a sheet, so its usual preselection (the
  // user's preferred departments) is applied here, as the default value.
  useDefaultOrganizations(facilityId, "encounter_departments", (defaults) => {
    if (!form.getValues("organizations").length) {
      form.resetField("organizations", { defaultValue: defaults });
    }
  });

  const tagIds = useWatch({ control: form.control, name: "tags" });
  const tagQueries = useTagConfigs({ ids: tagIds, facilityId });
  const selectedTags = tagQueries
    .map((query) => query.data)
    .filter(Boolean) as TagConfig[];

  // The backend allows one active and open account per patient in a facility,
  // so this is usually zero or one account.
  const { data: accountsResponse, isLoading: isLoadingAccounts } = useQuery({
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
    <ul className="mt-2 space-y-1 text-xs text-amber-800">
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

  const { mutateAsync: sendBatch } = useBatchRequest({});

  const { mutate: admit, isPending } = useMutation({
    mutationFn: async (values: AdmissionFormValues) => {
      const now = new Date().toISOString();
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
              service_period: { ...account.service_period, end: now },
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
            name: `${patientName} ${dayjs(now).format("YYYY-MM-DD")}`,
            status: AccountStatus.active,
            billing_status: AccountBillingStatus.open,
            service_period: { start: now },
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
          priority: "routine",
          hospitalization: { re_admission: values.re_admission },
          organizations: values.organizations.map(({ id }) => id),
          tags: values.tags.map((tag) => ({ tag })),
          patient: patientId,
          facility: facilityId,
          period: { start: now },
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
            { start: new Date(now), status: "active" },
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
        ignoreBlocker: true,
      });
    },
  });

  useNavigationBlocker(
    form.formState.isDirty && !isPending,
    t("unsaved_changes"),
  );

  // A sheet opens from its panel's content: an add button (styled like the
  // tag picker's) while nothing is picked, else a change button below it.
  const sheetTrigger = (
    isEmpty: boolean,
    addLabel: string,
    changeLabel: string,
  ) =>
    isEmpty ? (
      <Button
        type="button"
        variant="outline"
        className="h-10 w-full justify-start gap-2 border-strong-border px-2.5 font-normal text-placeholder-foreground shadow-none!"
      >
        <Plus className="size-3" />
        {addLabel}
      </Button>
    ) : (
      <Button type="button" variant="outline" size="sm">
        {changeLabel}
      </Button>
    );

  // No <form> element: the sheets render forms of their own (the bed
  // search), and React would bubble their submit events up to this one.
  return (
    <Form {...form}>
      <div className="space-y-4">
        <AdmissionPanel title={t("type_of_encounter")}>
          <FormField
            control={form.control}
            name="encounter_class"
            render={({ field }) => (
              <FormItem>
                <div className="grid gap-3 sm:grid-cols-2">
                  {ADMISSION_ENCOUNTER_CLASSES.map((value) => {
                    const Icon = ENCOUNTER_CLASS_ICONS[value];
                    return (
                      <Button
                        key={value}
                        type="button"
                        aria-pressed={field.value === value}
                        className={cn(
                          "h-auto min-h-20 w-full justify-start gap-3 p-3 text-left",
                          field.value === value &&
                            "ring-2 ring-primary text-primary",
                        )}
                        variant="outline"
                        onClick={() => field.onChange(value)}
                      >
                        <Icon className="size-6 shrink-0" />
                        <div className="min-w-0">
                          <div className="text-sm font-bold">
                            {t(`encounter_class__${value}`)}
                          </div>
                          <div className="text-xs whitespace-normal text-gray-500 wrap-break-word">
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
            name="re_admission"
            render={({ field }) => (
              <FormItem className="flex items-center gap-2">
                <FormControl>
                  <Checkbox
                    checked={field.value}
                    onCheckedChange={(checked) =>
                      field.onChange(checked === true)
                    }
                  />
                </FormControl>
                <FormLabel>{t("admission_is_readmission")}</FormLabel>
              </FormItem>
            )}
          />
        </AdmissionPanel>

        <div className="grid gap-4 md:grid-cols-2">
          <FormField
            control={form.control}
            name="organizations"
            render={({ field }) => (
              <FormItem>
                <AdmissionPanel
                  title={t("departments_and_teams")}
                  className="h-full"
                >
                  {field.value.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {field.value.map((organization) => (
                        <Badge
                          key={organization.id}
                          variant="blue"
                          className="max-w-full whitespace-normal capitalize [overflow-wrap:anywhere]"
                        >
                          {organization.name}
                        </Badge>
                      ))}
                    </div>
                  )}
                  <AdmissionDepartmentsSheet
                    facilityId={facilityId}
                    value={field.value}
                    onChange={field.onChange}
                    trigger={sheetTrigger(
                      !field.value.length,
                      t("admission_select_departments"),
                      t("admission_change_departments"),
                    )}
                  />
                  <FormMessage />
                </AdmissionPanel>
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="care_team"
            render={({ field }) => (
              <FormItem>
                <AdmissionPanel title={t("care_team")} className="h-full">
                  {field.value.length > 0 && (
                    <ul className="flex flex-col gap-1">
                      {field.value.map(({ member, role }) => (
                        <li
                          key={member.id}
                          className="flex items-center gap-2 rounded-lg border border-gray-200 p-2"
                        >
                          <Avatar
                            name={formatName(member, true)}
                            imageUrl={member.profile_picture_url}
                            className="size-9 shrink-0 rounded-full border border-white shadow-sm"
                          />
                          <div className="flex min-w-0 flex-col [overflow-wrap:anywhere]">
                            <span className="text-sm font-medium text-black">
                              {formatName(member)}
                            </span>
                            <span className="text-xs text-gray-500">
                              {role.display || role.code}
                            </span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                  <AdmissionCareTeamSheet
                    facilityId={facilityId}
                    value={field.value}
                    onChange={field.onChange}
                    trigger={sheetTrigger(
                      !field.value.length,
                      t("admission_add_care_team"),
                      t("admission_change_care_team"),
                    )}
                  />
                </AdmissionPanel>
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="bed"
            render={({ field }) => (
              <FormItem>
                <AdmissionPanel title={t("bed")} className="h-full">
                  {field.value && (
                    <div className="min-w-0 overflow-x-auto [overflow-wrap:anywhere] [&_[data-slot=badge]]:whitespace-normal">
                      <LocationTree location={field.value} />
                    </div>
                  )}
                  <AdmissionBedSheet
                    facilityId={facilityId}
                    value={field.value}
                    onChange={field.onChange}
                    trigger={sheetTrigger(
                      !field.value,
                      t("select_bed"),
                      t("admission_change_bed"),
                    )}
                  />
                </AdmissionPanel>
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="tags"
            render={({ field }) => (
              <FormItem>
                <AdmissionPanel title={t("encounter_tags")} className="h-full">
                  <FormControl>
                    <TagSelectorPopover
                      selected={selectedTags}
                      onChange={(tags) => {
                        field.onChange(tags.map((tag) => tag.id));
                      }}
                      resource={TagResource.ENCOUNTER}
                      facilityId={facilityId}
                    />
                  </FormControl>
                </AdmissionPanel>
              </FormItem>
            )}
          />
        </div>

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
                  <Skeleton className="h-32 w-full" />
                ) : (
                  <RadioGroup
                    value={field.value}
                    onValueChange={field.onChange}
                    aria-label={t("account")}
                    className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(16rem,1fr))]"
                  >
                    {openAccounts.map((account) => (
                      <AdmissionAccountOption
                        key={account.id}
                        value={account.id}
                        title={account.name}
                        disabled={!canLinkAccount}
                        badge={
                          <>
                            <Badge
                              variant={
                                ACCOUNT_BILLING_STATUS_COLORS[
                                  account.billing_status
                                ]
                              }
                            >
                              {t(account.billing_status)}
                            </Badge>
                            <Link
                              to="/facility/$facilityId/billing/account/$accountId"
                              params={{ facilityId, accountId: account.id }}
                              target="_blank"
                              aria-label={t("view_account")}
                              className="ml-auto text-gray-500 hover:text-gray-950"
                            >
                              <ExternalLink className="size-4" />
                            </Link>
                          </>
                        }
                      >
                        <AdmissionAccountSummary account={account} />
                      </AdmissionAccountOption>
                    ))}
                    <AdmissionAccountOption
                      value={CREATE_ACCOUNT}
                      title={t("admission_create_new_account")}
                      disabled={!canCreateNewAccount}
                      description={t(
                        mustCloseAccounts
                          ? "admission_create_new_account_closes_open"
                          : "admission_create_new_account_description",
                      )}
                    >
                      {openAccountDues}
                    </AdmissionAccountOption>
                    <AdmissionAccountOption
                      value={AUTO_MANAGED_ACCOUNT}
                      title={t("admission_auto_managed_account")}
                      disabled={false}
                      description={t(
                        mustCloseAccounts
                          ? "admission_auto_managed_account_uses_open"
                          : "admission_auto_managed_account_description",
                      )}
                    />
                  </RadioGroup>
                )}
                <FormMessage />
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
            disabled={isPending || isLoadingAccounts}
            onClick={form.handleSubmit((values) => admit(values))}
          >
            {t(isPending ? "admitting" : "admit_patient")}
          </Button>
        </div>
      </div>
    </Form>
  );
}
