import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Info, Loader } from "lucide-react";
import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import * as z from "zod";

import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";

import BackButton from "@/components/Common/BackButton";
import Page from "@/components/Common/Page";

import mutate from "@/Utils/request/mutate";
import query from "@/Utils/request/query";
import {
  PatientIdentifierConfigCreate,
  PatientIdentifierConfigStatus,
  PatientIdentifierConfigUpdate,
  PatientIdentifierUse,
} from "@/types/patient/patientIdentifierConfig/patientIdentifierConfig";
import patientIdentifierConfigApi from "@/types/patient/patientIdentifierConfig/patientIdentifierConfigApi";

interface PatientIdentifierConfigFormProps {
  facilityId?: string;
  configId?: string;
  onSuccess?: () => void;
}

export default function PatientIdentifierConfigForm({
  facilityId,
  configId,
  onSuccess,
}: PatientIdentifierConfigFormProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const getFormSchema = (isAutoMaintained: boolean) =>
    z.object({
      config: z.object({
        use: z.enum(PatientIdentifierUse),
        description: isAutoMaintained
          ? z.string().trim().optional().nullable()
          : z.string().trim().min(1, t("field_required")),
        system: z.string().trim().min(1, t("field_required")),
        required: z.boolean(),
        unique: z.boolean(),
        regex: z.string().refine(
          (val) => {
            if (!val) return true;
            try {
              new RegExp(val);
              return true;
            } catch {
              return false;
            }
          },
          { error: t("invalid_regex") },
        ),
        display: z.string().trim().min(1, t("field_required")),
        default_value: z.string().trim().optional().nullable(),
        retrieve_config: z.object({
          retrieve_with_dob: z.boolean().optional(),
          retrieve_with_year_of_birth: z.boolean().optional(),
          retrieve_with_otp: z.boolean().optional(),
          // Not edited here, but kept: the parsed values are what is sent,
          // and the backend replaces retrieve_config with them.
          retrieve_partial_search: z.boolean().optional(),
        }),
      }),
      status: z.enum(PatientIdentifierConfigStatus),
      facility: z.string().optional().nullable(),
    });

  const { data: config, isLoading } = useQuery({
    queryKey: ["patientIdentifierConfig", configId, facilityId],
    queryFn: query(patientIdentifierConfigApi.retrievePatientIdentifierConfig, {
      pathParams: { external_id: configId || "" },
    }),
    enabled: !!configId,
  });

  const isAutoMaintained = !!config && config.config.auto_maintained;
  const formSchema = getFormSchema(isAutoMaintained);

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      config: {
        use: PatientIdentifierUse.usual,
        description: "",
        system: "",
        required: false,
        unique: false,
        regex: "",
        display: "",
        retrieve_config: {
          retrieve_with_dob: false,
          retrieve_with_year_of_birth: false,
          retrieve_with_otp: false,
          retrieve_partial_search: false,
        },
      },
      status: PatientIdentifierConfigStatus.draft,
      facility: facilityId || null,
    },
  });

  useEffect(() => {
    if (config && !isLoading) {
      form.reset({
        config: config.config,
        status: config.status,
        facility: config.facility,
      });
    }
  }, [config, form, isLoading]);

  const { mutate: createConfig, isPending: isCreating } = useMutation({
    mutationFn: mutate(
      patientIdentifierConfigApi.createPatientIdentifierConfig,
    ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["patientIdentifierConfig"] });
      queryClient.invalidateQueries({
        queryKey: ["facility"],
        exact: false,
      });
      onSuccess?.();
    },
  });

  const { mutate: updateConfig, isPending: isUpdating } = useMutation({
    mutationFn: mutate(
      patientIdentifierConfigApi.updatePatientIdentifierConfig,
      {
        pathParams: { external_id: config?.id || configId || "" },
      },
    ),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["patientIdentifierConfig"],
      });
      queryClient.invalidateQueries({
        queryKey: ["facility"],
        exact: false,
      });
      onSuccess?.();
    },
  });

  function onSubmit(values: z.infer<typeof formSchema>) {
    if (config) {
      updateConfig(values as PatientIdentifierConfigUpdate);
    } else {
      createConfig(values as PatientIdentifierConfigCreate);
    }
  }

  const formContent = (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)}>
        {isLoading ? (
          <div className="flex justify-center items-center h-full">
            <Loader className="w-4 h-4 animate-spin" />
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-4">
              {/* Identifier Details Section */}
              {!isAutoMaintained && (
                <div>
                  <h2 className="text-lg font-semibold mb-1">
                    {t("identifier_details")}
                  </h2>
                  <FormDescription>
                    {t("identifier_details_help")}
                  </FormDescription>
                  <div className="mt-3 grid grid-cols-1 md:grid-cols-1 gap-6">
                    <FormField
                      control={form.control}
                      name="config.use"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{t("use")}</FormLabel>
                          <FormControl>
                            <Select
                              onValueChange={field.onChange}
                              value={field.value}
                            >
                              <SelectTrigger ref={field.ref}>
                                <SelectValue placeholder={t("select_use")} />
                              </SelectTrigger>
                              <SelectContent>
                                {Object.values(PatientIdentifierUse).map(
                                  (use) => (
                                    <SelectItem key={use} value={use}>
                                      {t(use)}
                                    </SelectItem>
                                  ),
                                )}
                              </SelectContent>
                            </Select>
                          </FormControl>
                          <FormDescription>{t("use_help")}</FormDescription>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="config.display"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{t("display")}</FormLabel>
                          <FormControl>
                            <Input
                              {...field}
                              placeholder={t("eg_national_id_card")}
                            />
                          </FormControl>
                          <FormDescription>{t("display_help")}</FormDescription>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="config.description"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{t("description")}</FormLabel>
                          <FormControl>
                            <Input
                              {...field}
                              value={field.value || ""}
                              placeholder={t("eg_national_id")}
                            />
                          </FormControl>
                          <FormDescription>
                            {t("description_help")}
                          </FormDescription>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="config.system"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{t("system")}</FormLabel>
                          <FormControl>
                            <Input
                              {...field}
                              placeholder="https://example.org/identifier-system"
                            />
                          </FormControl>
                          <FormDescription>{t("system_help")}</FormDescription>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="config.regex"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{t("regex")}</FormLabel>
                          <FormControl>
                            <Input
                              {...field}
                              placeholder={t("eg_regex_pattern")}
                            />
                          </FormControl>
                          <FormDescription>{t("regex_help")}</FormDescription>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>
                </div>
              )}

              {/* Retrieval Options Section */}
              <div>
                <h2 className="text-lg font-semibold mb-1">
                  {t("retrieval_options")}
                </h2>
                <FormDescription>{t("retrieval_options_help")}</FormDescription>
                <div className="mt-3 grid grid-cols-1 md:grid-cols-1 gap-6">
                  {/* <FormField
              control={form.control}
              name="config.retrieve_config.retrieve_with_dob"
              render={({ field }) => (
                <FormItem className="flex flex-col md:flex-row md:items-center justify-between rounded-lg border p-4 gap-2 md:gap-0">
                  <div className="flex-1">
                    <FormLabel className="text-base font-medium">
                      {t("retrieve_with_dob")}
                    </FormLabel>
                    <FormDescription>
                      {t("retrieve_with_dob_help")}
                    </FormDescription>
                  </div>
                  <FormControl>
                    <Switch
                      checked={field.value}
                      onCheckedChange={field.onChange}
                    />
                  </FormControl>
                </FormItem>
              )}
            /> */}
                  <FormField
                    control={form.control}
                    name="config.retrieve_config.retrieve_with_year_of_birth"
                    render={({ field }) => (
                      <FormItem className="flex flex-col md:flex-row md:items-center justify-between rounded-lg border p-4 gap-2 md:gap-0">
                        <div className="flex-1">
                          <FormLabel className="text-base font-medium">
                            {t("retrieve_with_year_of_birth")}
                          </FormLabel>
                          <FormDescription>
                            {t("retrieve_with_year_of_birth_help")}
                          </FormDescription>
                        </div>
                        <FormControl>
                          <Switch
                            checked={field.value}
                            onCheckedChange={field.onChange}
                          />
                        </FormControl>
                      </FormItem>
                    )}
                  />
                  {/* <FormField
              control={form.control}
              name="config.retrieve_config.retrieve_with_otp"
              render={({ field }) => (
                <FormItem className="flex flex-col md:flex-row md:items-center justify-between rounded-lg border p-4 gap-2 md:gap-0">
                  <div className="flex-1">
                    <FormLabel className="text-base font-medium">
                      {t("retrieve_with_otp")}
                    </FormLabel>
                    <FormDescription>
                      {t("retrieve_with_otp_help")}
                    </FormDescription>
                  </div>
                  <FormControl>
                    <Switch
                      checked={field.value}
                      onCheckedChange={field.onChange}
                    />
                  </FormControl>
                </FormItem>
              )}
            /> */}
                </div>
              </div>

              {/* Validation & Uniqueness Section */}
              {!isAutoMaintained && (
                <div>
                  <h2 className="text-lg font-semibold mb-1">
                    {t("validation_and_uniqueness")}
                  </h2>
                  <FormDescription>
                    {t("validation_and_uniqueness_help")}
                  </FormDescription>
                  <div className="mt-3 grid grid-cols-1 md:grid-cols-1 gap-1">
                    <FormField
                      control={form.control}
                      name="config.required"
                      render={({ field }) => (
                        <FormItem className="flex flex-col md:flex-row md:items-center justify-between rounded-lg border p-4 gap-2 md:gap-0">
                          <div className="flex-1">
                            <FormLabel className="text-base font-medium">
                              {t("required")}
                            </FormLabel>
                            <FormDescription>
                              {t("required_help")}
                            </FormDescription>
                          </div>
                          <FormControl>
                            <Switch
                              checked={field.value}
                              onCheckedChange={field.onChange}
                            />
                          </FormControl>
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="config.unique"
                      render={({ field }) => (
                        <FormItem className="flex flex-col md:flex-row md:items-center justify-between rounded-lg border p-4 gap-2 md:gap-0">
                          <div className="flex-1">
                            <FormLabel className="text-base font-medium">
                              {t("unique")}
                            </FormLabel>
                            <FormDescription>
                              {t("unique_help")}
                            </FormDescription>
                          </div>
                          <FormControl>
                            <Switch
                              checked={field.value}
                              onCheckedChange={field.onChange}
                            />
                          </FormControl>
                        </FormItem>
                      )}
                    />
                  </div>
                </div>
              )}

              {/* Serial Number Mode Selection */}
              {!isAutoMaintained && (
                <div>
                  <h2 className="text-lg font-semibold mb-1">
                    {t("serial_number_mode")}
                  </h2>
                  <FormDescription>
                    {t("serial_number_mode_help")}
                  </FormDescription>
                  <RadioGroup
                    value={form.watch("config.default_value") ? "auto" : "user"}
                    onValueChange={(v) => {
                      if (v === "user") {
                        form.setValue("config.default_value", null, {
                          shouldDirty: true,
                        });
                      } else if (v === "auto") {
                        form.setValue(
                          "config.default_value",
                          "f'{patient_count}'",
                          { shouldDirty: true },
                        );
                      }
                    }}
                    className="flex flex-row gap-6 mt-3"
                  >
                    <div className="flex items-center gap-2">
                      <RadioGroupItem value="user" id="serial-user" />
                      <label
                        htmlFor="serial-user"
                        className="text-sm cursor-pointer"
                      >
                        {t("serial_number_mode_user")}
                      </label>
                    </div>
                    <div className="flex items-center gap-2">
                      <RadioGroupItem value="auto" id="serial-auto" />
                      <label
                        htmlFor="serial-auto"
                        className="text-sm cursor-pointer"
                      >
                        {t("serial_number_mode_auto")}
                      </label>
                    </div>
                  </RadioGroup>
                </div>
              )}

              {/* Default Value Section - only show if auto-generated */}
              {form.watch("config.default_value") && (
                <div>
                  <h2 className="text-lg font-semibold mb-1">
                    {t("default_value")}
                  </h2>
                  <FormField
                    control={form.control}
                    name="config.default_value"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t("default_value_title")}</FormLabel>
                        <FormControl>
                          <Input
                            {...field}
                            value={field.value || ""}
                            placeholder={t("eg_default_value")}
                          />
                        </FormControl>
                        <div className="flex items-center gap-2">
                          <FormDescription>
                            {t("default_value_help")}
                          </FormDescription>
                          <Popover>
                            <PopoverTrigger asChild>
                              <Button
                                variant="ghost"
                                type="button"
                                aria-label={t("more_info")}
                                className="h-auto w-auto p-1 text-muted-foreground hover:text-primary"
                              >
                                <Info className="w-4 h-4" />
                              </Button>
                            </PopoverTrigger>
                            <PopoverContent align="start">
                              <div className="font-semibold mb-1">
                                {t("supported_variables")}
                              </div>
                              <ul className="list-disc list-inside mb-1">
                                <li>
                                  <code>{"{patient_count}"}</code>:{" "}
                                  {t("patient_count_help")}
                                </li>
                                <li>
                                  <code>{"{current_year_yy}"}</code>:{" "}
                                  {t("current_year_yy_help")}
                                </li>
                                <li>
                                  <code>{"{current_year_yyyy}"}</code>:{" "}
                                  {t("current_year_yyyy_help")}
                                </li>
                              </ul>
                              <div className="mb-1">{t("arithmetic_help")}</div>
                              <div className="font-mono bg-background rounded px-2 py-1 inline-block">
                                f'#Patient{"{patient_count} + 100"}
                                {"{current_year_yy}"}'
                              </div>
                            </PopoverContent>
                          </Popover>
                        </div>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              )}

              {/* Status Section */}
              <div>
                <h2 className="text-lg font-semibold mb-1">{t("status")}</h2>
                <FormDescription>{t("status_help")}</FormDescription>
                <div className="max-w-xs">
                  <FormField
                    control={form.control}
                    name="status"
                    render={({ field }) => (
                      <FormItem className="mt-2">
                        <FormLabel>{t("status")}</FormLabel>
                        <FormControl>
                          <Select
                            onValueChange={field.onChange}
                            value={field.value}
                          >
                            <SelectTrigger ref={field.ref}>
                              <SelectValue placeholder={t("select_status")} />
                            </SelectTrigger>
                            <SelectContent>
                              {Object.values(PatientIdentifierConfigStatus).map(
                                (status) => (
                                  <SelectItem key={status} value={status}>
                                    {t(status)}
                                  </SelectItem>
                                ),
                              )}
                            </SelectContent>
                          </Select>
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </div>
            </div>
            <Button
              type="submit"
              className="w-full mt-6"
              disabled={!form.formState.isDirty || isCreating || isUpdating}
            >
              {isCreating || isUpdating ? (
                <span className="flex items-center gap-2">
                  <svg
                    className="animate-spin h-5 w-5 text-white"
                    xmlns="http://www.w3.org/2000/svg"
                    fill="none"
                    viewBox="0 0 24 24"
                  >
                    <circle
                      className="opacity-25"
                      cx="12"
                      cy="12"
                      r="10"
                      stroke="currentColor"
                      strokeWidth="4"
                    ></circle>
                    <path
                      className="opacity-75"
                      fill="currentColor"
                      d="M4 12a8 8 0 018-8v8z"
                    ></path>
                  </svg>
                  {t("saving")}
                </span>
              ) : config ? (
                t("update")
              ) : (
                t("create")
              )}
            </Button>
          </>
        )}
      </form>
    </Form>
  );

  if (onSuccess) {
    return formContent;
  }

  const title = t(
    configId
      ? "edit_patient_identifier_config"
      : "add_patient_identifier_config",
  );

  return (
    <Page
      title={title}
      back={
        <BackButton variant="outline" size="icon" aria-label={t("back")}>
          <ArrowLeft className="size-4" />
          <span className="sr-only">{t("back")}</span>
        </BackButton>
      }
      className="space-y-4"
    >
      <div className="space-y-4">{formContent}</div>
    </Page>
  );
}
