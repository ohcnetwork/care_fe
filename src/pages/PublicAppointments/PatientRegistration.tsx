import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearch } from "@tanstack/react-router";
import type { TFunction } from "i18next";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { z } from "zod";

import careConfig from "@careConfig";

import RadioInput from "@/components/ui/RadioInput";
import { Button } from "@/components/ui/button";
import DateField from "@/components/ui/date-field";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

import GovtOrganizationPicker from "@/components/Organization/GovtOrganizationPicker";
import { isGeoOrganizationValid } from "@/components/Patient/PatientRegistration";

import { useNavigationBlocker } from "@/hooks/useNavigationBlocker";
import { usePatientContext } from "@/hooks/usePatientUser";

import { GENDERS, GENDER_TYPES } from "@/common/constants";
import { validateName } from "@/common/validation";

import mutate from "@/Utils/request/mutate";
import query from "@/Utils/request/query";
import { dateQueryString, goBack } from "@/Utils/utils";
import validators from "@/Utils/validators";
import { navigate } from "@/lib/router/navigate";
import { PublicPatientRead } from "@/types/emr/patient/patient";
import publicPatientApi from "@/types/emr/patient/publicPatientApi";
import { Organization } from "@/types/organization/organization";
import organizationApi from "@/types/organization/organizationApi";

type PatientRegistrationProps = {
  facilityId?: string;
  staffId?: string;
};

function createFormSchema(
  minGeoOrganizationLevelsRequired: number | undefined,
  t: TFunction,
) {
  return z
    .object({
      name: z
        .string()
        .trim()
        .min(1, t("field_required"))
        .refine(validateName, t("min_char_length_error", { min_length: 3 })),
      gender: z.enum(GENDERS, { error: t("gender_is_required") }),
      address: z.string().trim().min(1, t("field_required")),
      age: z.string().optional(),
      date_of_birth: z.date().or(z.string()).optional(),
      pincode: validators().pincode,
      geo_organization: z.string().min(
        1,
        minGeoOrganizationLevelsRequired
          ? t("govt_organization_required_depth_validation", {
              depth: minGeoOrganizationLevelsRequired,
            })
          : t("organization_required"),
      ),
      ageInputType: z.enum(["age", "date_of_birth"]),
    })
    .superRefine((data, ctx) => {
      const field = data.ageInputType === "age" ? "age" : "date_of_birth";
      if (!data[field]) {
        ctx.addIssue({
          code: "custom",
          message: t("field_required"),
          path: [field],
        });
        return;
      }
      if (
        field === "age" &&
        data.age &&
        !isNaN(Number(data.age)) &&
        Number(data.age) < 0
      ) {
        ctx.addIssue({
          code: "custom",
          message: t("age_less_than_0"),
          path: ["age"],
        });
      }
    });
}

export default function PublicPatientRegistration(
  props: PatientRegistrationProps,
) {
  const { staffId } = props;
  const { t } = useTranslation();
  const { slotId, reason, date } = useSearch({ strict: false });
  const isBooking = !!(props.facilityId && staffId);

  const queryClient = useQueryClient();

  const goBackToPatientSelect = () => {
    const { facilityId } = props;
    if (!facilityId || !staffId) {
      goBack("/patient/profile");
      return;
    }
    // The booking replaced itself with this page, so return to it the same way.
    navigate({
      to: "/facility/$facilityId/appointments/$staffId/book-appointment",
      params: { facilityId, staffId },
      search: { step: slotId ? "patient" : "time", slotId, date, reason },
      replace: true,
    });
  };

  const patientUserContext = usePatientContext();
  const tokenData = patientUserContext?.tokenData;
  const title = isBooking
    ? t("patient_registration")
    : patientUserContext?.patients?.length
      ? t("add_a_family_member")
      : t("add_a_person");

  const [selectedGeoOrg, setSelectedGeoOrg] = useState<Organization | null>(
    null,
  );
  const { minGeoOrganizationLevelsRequired, defaultGeoOrganization } =
    careConfig.patientRegistration;
  const isGeoOrgValid = (organization: Organization) =>
    isGeoOrganizationValid(organization, {
      required: minGeoOrganizationLevelsRequired == null,
      requiredDepth: minGeoOrganizationLevelsRequired,
    });
  const { data: defaultGeoOrg } = useQuery({
    queryKey: ["govt-organization", defaultGeoOrganization],
    queryFn: query(organizationApi.getPublicOrganization, {
      pathParams: { id: defaultGeoOrganization ?? "" },
      silent: true,
    }),
    enabled: !!defaultGeoOrganization,
  });

  const patientSchema = useMemo(
    () => createFormSchema(minGeoOrganizationLevelsRequired, t),
    [minGeoOrganizationLevelsRequired, t],
  );

  const formResolver = zodResolver(patientSchema);

  const form = useForm({
    resolver: formResolver,
    defaultValues: {
      name: "",
      ageInputType: "date_of_birth",
      address: "",
    },
  });

  const {
    mutate: createPatient,
    isPending: isCreatingPatient,
    isSuccess: isPatientCreated,
  } = useMutation({
    mutationFn: mutate(publicPatientApi.create, {
      headers: {
        Authorization: `Bearer ${tokenData.token}`,
      },
    }),
    onSuccess: (data: PublicPatientRead) => {
      toast.success(t("patient_created_successfully"));
      queryClient.invalidateQueries({
        queryKey: ["patients"],
      });
      patientUserContext?.setSelectedPatient(data);
      if (!props.facilityId || !staffId) {
        navigate({ to: "/patient/profile", replace: true });
        return;
      }
      navigate({
        to: "/facility/$facilityId/appointments/$staffId/book-appointment",
        params: { facilityId: props.facilityId, staffId },
        search: {
          step: slotId ? "confirm" : "time",
          slotId,
          date,
          reason,
          patientId: data.id,
        },
        replace: true,
      });
    },
  });

  const onSubmit = form.handleSubmit((data) => {
    const formattedData = {
      name: data.name,
      gender: data.gender,
      address: data.address || "",
      date_of_birth:
        data.ageInputType === "date_of_birth"
          ? dateQueryString(data.date_of_birth)
          : undefined,
      age: data.ageInputType === "age" ? Number(data.age) : undefined,
      pincode: data.pincode,
      geo_organization: data.geo_organization,
    };
    createPatient(formattedData);
  });

  const appliedDefaultGeoOrg = useRef(false);
  const pickedGeoOrg = useRef(false);
  useEffect(() => {
    if (!defaultGeoOrg || appliedDefaultGeoOrg.current) return;
    if (pickedGeoOrg.current) return;
    appliedDefaultGeoOrg.current = true;
    if (form.getValues("geo_organization")) return;
    setSelectedGeoOrg(defaultGeoOrg);
    if (isGeoOrgValid(defaultGeoOrg)) {
      form.setValue("geo_organization", defaultGeoOrg.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaultGeoOrg]);

  // `isDirty` is true after empty fields report on mount, so count real changes.
  const hasChanges = Object.keys(form.formState.dirtyFields).length > 0;
  useNavigationBlocker(
    hasChanges && !isCreatingPatient && !isPatientCreated,
    t("unsaved_changes"),
  );

  // const [showAutoFilledPincode, setShowAutoFilledPincode] = useState(false);

  return (
    <>
      <div className="container mx-auto max-w-3xl px-4 pt-6">
        <Button
          variant="ghost"
          size="sm"
          type="button"
          onClick={goBackToPatientSelect}
        >
          <ArrowLeft />
          {t("back")}
        </Button>
      </div>
      <Form {...form}>
        <form onSubmit={onSubmit} className="mx-auto space-y-6">
          <div className="container mx-auto max-w-3xl p-4">
            <h1 className="text-2xl font-bold tracking-tight md:text-3xl">
              {title}
            </h1>
            <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
              <ShieldCheck className="size-4 shrink-0 text-primary-700" />
              {t("phone_number_verified")}:{" "}
              <span className="font-medium text-foreground tabular-nums">
                {tokenData.phoneNumber}
              </span>
            </p>

            <div className="mt-5 flex flex-col space-y-6 rounded-2xl border bg-card p-5 shadow-sm md:p-6">
              <FormField
                control={form.control}
                name="name"
                render={({ field }) => (
                  <FormItem className="flex flex-col">
                    <FormLabel aria-required>{t("patient_name")}</FormLabel>
                    <FormControl>
                      <Input {...field} placeholder={t("type_name")} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="gender"
                render={({ field }) => (
                  <FormItem className="flex flex-col">
                    <FormLabel aria-required>{t("sex")}</FormLabel>
                    <FormControl>
                      <RadioInput
                        {...field}
                        onValueChange={field.onChange}
                        options={GENDER_TYPES.map((g) => ({
                          value: g.id,
                          label: t(`GENDER__${g.id}`),
                        }))}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="flex flex-col gap-4">
                <FormField
                  control={form.control}
                  name="ageInputType"
                  render={({ field }) => (
                    <FormItem className="flex flex-col">
                      <FormLabel aria-required>
                        {t("date_of_birth_or_age")}
                      </FormLabel>
                      <FormControl>
                        <RadioInput
                          {...field}
                          onValueChange={field.onChange}
                          options={[
                            {
                              value: "date_of_birth",
                              label: t("date_of_birth"),
                            },
                            { value: "age", label: t("age") },
                          ]}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {form.watch("ageInputType") === "date_of_birth" && (
                  <FormField
                    control={form.control}
                    name="date_of_birth"
                    render={({ field }) => (
                      <FormItem className="flex flex-col">
                        <FormLabel aria-required>
                          {t("date_of_birth")}
                        </FormLabel>
                        <FormControl>
                          <DateField
                            date={
                              field.value ? new Date(field.value) : undefined
                            }
                            onChange={(date) =>
                              field.onChange(dateQueryString(date))
                            }
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                )}

                {form.watch("ageInputType") === "age" && (
                  <FormField
                    control={form.control}
                    name="age"
                    render={({ field }) => (
                      <FormItem className="flex flex-col">
                        <FormLabel aria-required>{t("age")}</FormLabel>
                        <FormControl>
                          <Input
                            type="number"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            {...field}
                            placeholder={t("type_patient_age")}
                          />
                        </FormControl>
                        <FormMessage />
                        <span className="text-xs text-gray-500">
                          {t("age_notice")}
                        </span>
                        {form.getValues("age") && (
                          <div className="text-sm font-bold">
                            {Number(form.getValues("age")) <= 0 ? (
                              <span className="text-red-600">
                                {t("invalid_age")}
                              </span>
                            ) : (
                              <span className="text-violet-600">
                                {t("year_of_birth")}:{" "}
                                {new Date().getFullYear() -
                                  Number(form.getValues("age"))}
                              </span>
                            )}
                          </div>
                        )}
                      </FormItem>
                    )}
                  />
                )}
              </div>
            </div>

            <div className="mt-4 space-y-6 rounded-2xl border bg-card p-5 shadow-sm md:p-6">
              <FormField
                control={form.control}
                name="address"
                render={({ field }) => (
                  <FormItem className="flex flex-col">
                    <FormLabel aria-required>{t("current_address")}</FormLabel>
                    <FormControl>
                      <Textarea {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="pincode"
                render={({ field }) => (
                  <FormItem className="flex flex-col">
                    <FormLabel aria-required>{t("pincode")}</FormLabel>
                    <FormControl>
                      <Input
                        {...field}
                        onChange={(e) => {
                          const value = e.target.value
                            ? Number(e.target.value)
                            : undefined;
                          field.onChange(value);
                        }}
                        inputMode="numeric"
                        pattern="[0-9]*"
                        type="number"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="geo_organization"
                render={({ field, fieldState }) => (
                  <FormItem className="flex flex-col">
                    <FormControl>
                      <GovtOrganizationPicker
                        ref={field.ref}
                        aria-invalid={!!fieldState.error}
                        required={minGeoOrganizationLevelsRequired == null}
                        requiredDepth={minGeoOrganizationLevelsRequired}
                        authToken={tokenData.token}
                        value={selectedGeoOrg}
                        onChange={(organization) => {
                          pickedGeoOrg.current = true;
                          setSelectedGeoOrg(organization);
                          field.onChange(
                            organization && isGeoOrgValid(organization)
                              ? organization.id
                              : "",
                          );
                        }}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
          </div>

          <div className="sticky bottom-0 z-20 bg-linear-to-t from-soft-background via-soft-background to-transparent pt-4">
            <div className="container mx-auto flex max-w-3xl items-center justify-end gap-3 px-4 py-3">
              <Button
                variant="outline"
                size="lg"
                type="button"
                onClick={goBackToPatientSelect}
              >
                {t("cancel")}
              </Button>
              <Button
                variant="primary"
                size="lg"
                type="submit"
                disabled={isCreatingPatient}
              >
                {t("register_patient")}
              </Button>
            </div>
          </div>
        </form>
      </Form>
    </>
  );
}
