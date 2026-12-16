import { zodResolver } from "@hookform/resolvers/zod";
import { PlusCircle, XCircle } from "lucide-react";
import { useEffect } from "react";
import { useFieldArray, useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import * as z from "zod";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";

import ComboboxQuantityInput from "@/components/Common/ComboboxQuantityInput";
import ValueSetSelect from "@/components/Questionnaire/ValueSetSelect";

import Page from "@/components/Common/Page";
import { FormSkeleton } from "@/components/Common/SkeletonLoading";
import { navigate } from "@/lib/router/navigate";
import { Code, CodeSchema } from "@/types/base/code/code";
import { slugValueSchema } from "@/types/base/slug/schema";
import {
  ContainerSpec,
  Preference,
  SpecimenDefinitionCreate,
  SpecimenDefinitionRead,
  SpecimenDefinitionStatus,
  wholeSpecimenQuantity,
} from "@/types/emr/specimenDefinition/specimenDefinition";
import specimenDefinitionApi from "@/types/emr/specimenDefinition/specimenDefinitionApi";
import { TERMINOLOGY_SYSTEMS } from "@/types/valueSet/valueSet";
import { zodDecimal } from "@/Utils/decimal";
import mutate from "@/Utils/request/mutate";
import query from "@/Utils/request/query";
import { generateSlugValue } from "@/Utils/slug";
import { goBack } from "@/Utils/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

/** A typed retention time is in hours until another unit is picked. */
const RETENTION_TIME_UNIT: Code = {
  system: TERMINOLOGY_SYSTEMS.UCUM,
  code: "h",
  display: "hour",
};

const typeTestedSchema = z.object({
  is_derived: z.boolean(),
  preference: z.enum(Preference),
  container: z
    .object({
      description: z.string().optional(),
      capacity: z
        .object({
          value: zodDecimal(),
          unit: CodeSchema,
        })
        .nullable()
        .optional(),
      minimum_volume: z
        .object({
          quantity: z
            .object({
              value: zodDecimal(),
              unit: CodeSchema,
            })
            .optional()
            .nullable(),
          string: z.string().optional(),
        })
        .optional(),
      cap: CodeSchema.optional(),
      preparation: z.string().optional(),
    })
    .nullable()
    .optional(),
  requirement: z.string().optional(),
  retention_time: z
    .object({
      value: zodDecimal(),
      unit: CodeSchema,
    })
    .nullable()
    .optional(),
  single_use: z.boolean().nullable(),
});

interface SpecimenDefinitionFormProps {
  facilityId: string;
  specimenSlug?: string;
  onSuccess?: () => void;
  onCancel?: () => void;
}

export default function SpecimenDefinitionForm({
  facilityId,
  specimenSlug,
  onSuccess,
  onCancel,
}: SpecimenDefinitionFormProps) {
  const { t } = useTranslation();

  const isEditMode = Boolean(specimenSlug);

  const { data: specimenDefinition, isFetching } = useQuery({
    queryKey: ["specimenDefinitions", facilityId, specimenSlug],
    queryFn: query(specimenDefinitionApi.retrieveSpecimenDefinition, {
      pathParams: { facilityId, specimenSlug },
    }),
    enabled: isEditMode,
  });

  if (isEditMode && isFetching) {
    return (
      <Page title={t("update_specimen_definition")} hideTitleOnPage>
        <div className="container mx-auto max-w-3xl">
          <div className="mb-6">
            <h1 className="text-xl font-semibold text-gray-900">
              {t("update_specimen_definition")}
            </h1>
          </div>
          <FormSkeleton rows={10} />
        </div>
      </Page>
    );
  }

  return (
    <SpecimenDefinitionFormContent
      facilityId={facilityId}
      specimenSlug={specimenSlug}
      initialData={specimenDefinition}
      onSuccess={onSuccess}
      onCancel={onCancel}
    />
  );
}

interface SpecimenDefinitionFormContentProps {
  facilityId: string;
  specimenSlug?: string;
  initialData?: SpecimenDefinitionRead;
  onSuccess?: () => void;
  onCancel?: () => void;
}

function CollectionCodeField({
  label,
  placeholder,
  system,
  value,
  onChange,
}: {
  label: string;
  placeholder: string;
  system: string;
  value?: Code | null;
  onChange: (code: Code | null) => void;
}) {
  const { t } = useTranslation();
  return (
    <FormItem className="flex min-w-0 flex-col">
      <FormLabel>{label}</FormLabel>
      <div className="flex items-center gap-1">
        <FormControl>
          <ValueSetSelect
            className="min-w-0 flex-1 justify-between font-normal"
            system={system}
            placeholder={placeholder}
            value={value}
            onSelect={onChange}
          />
        </FormControl>
        {value && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t("remove_name", { name: label })}
            onClick={() => onChange(null)}
          >
            <XCircle />
          </Button>
        )}
      </div>
      <FormMessage />
    </FormItem>
  );
}

function SpecimenDefinitionFormContent({
  facilityId,
  specimenSlug,
  initialData,
  onSuccess,
  onCancel = () =>
    goBack(
      specimenSlug
        ? `/facility/${facilityId}/settings/specimen_definitions/${specimenSlug}`
        : `/facility/${facilityId}/settings/specimen_definitions`,
    ),
}: SpecimenDefinitionFormContentProps) {
  const { t } = useTranslation();
  const isEditMode = Boolean(specimenSlug);

  const formSchema = z.object({
    title: z.string().trim().min(1, t("field_required")),
    slug_value: slugValueSchema(),
    status: z.enum(SpecimenDefinitionStatus),
    description: z.string().trim().min(1, t("field_required")),
    derived_from_uri: z
      .url({ message: t("invalid_url") })
      .or(z.literal(""))
      .optional(),
    type_collected: CodeSchema,
    patient_preparation: z.array(CodeSchema).min(0),
    collection: z
      .object({
        code: CodeSchema.nullish(),
        quantity: z
          .object({ value: z.string(), unit: CodeSchema.optional() })
          .nullish()
          .superRefine((quantity, ctx) => {
            if (!quantity) return;
            if (!wholeSpecimenQuantity(quantity.value)) {
              ctx.addIssue({
                code: "custom",
                message: t("invalid_quantity"),
              });
            } else if (!quantity.unit) {
              ctx.addIssue({
                code: "custom",
                message: t("field_required"),
              });
            }
          }),
        method: CodeSchema.nullish(),
        body_site: CodeSchema.nullish(),
      })
      .optional(),
    type_tested: typeTestedSchema.optional(),
  });

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      title: initialData?.title,
      slug_value: initialData?.slug_config.slug_value,
      status: initialData?.status ?? SpecimenDefinitionStatus.active,
      description: initialData?.description,
      derived_from_uri: initialData?.derived_from_uri ?? undefined,
      type_collected: initialData?.type_collected,
      patient_preparation: initialData?.patient_preparation ?? [],
      collection: initialData?.collection ?? undefined,
      type_tested: initialData?.type_tested ?? {
        is_derived: false,
        preference: Preference.preferred,
        container: {
          description: initialData?.type_tested?.container?.description,
          capacity: initialData?.type_tested?.container?.capacity,
          minimum_volume: initialData?.type_tested?.container?.minimum_volume,
          cap: initialData?.type_tested?.container?.cap,
          preparation: initialData?.type_tested?.container?.preparation,
        },
        requirement: initialData?.type_tested?.requirement,
        retention_time: initialData?.type_tested?.retention_time,
        single_use: false,
      },
    },
  });

  const queryClient = useQueryClient();

  const { fields, append, remove, update } = useFieldArray({
    control: form.control,
    name: "patient_preparation",
  });

  useEffect(() => {
    if (initialData) return;

    const subscription = form.watch((value, { name }) => {
      if (name === "title") {
        form.setValue("slug_value", generateSlugValue(value.title), {
          shouldValidate: true,
        });
      }
    });
    return () => subscription.unsubscribe();
  }, [form, initialData]);

  const handleTypeCollectedSelect = (code: Code) => {
    form.setValue("type_collected", code);
  };

  const handleCapTypeSelect = (code: Code) => {
    form.setValue("type_tested.container.cap", code);
  };

  const cleanContainerData = (container: ContainerSpec | null | undefined) => {
    if (!container) return undefined;

    const hasContent =
      container.description ||
      container.preparation ||
      container.capacity ||
      container.cap ||
      container.minimum_volume?.quantity ||
      container.minimum_volume?.string;

    if (!hasContent) return undefined;

    const cleanedContainer = { ...container };
    if (
      container.minimum_volume &&
      !container.minimum_volume.quantity &&
      !container.minimum_volume.string
    ) {
      delete cleanedContainer.minimum_volume;
    }

    return cleanedContainer;
  };

  const { mutate: createSpecimenDefinition, isPending: isCreating } =
    useMutation({
      mutationFn: mutate(specimenDefinitionApi.createSpecimenDefinition, {
        pathParams: { facilityId },
      }),
      onSuccess: () => {
        toast.success(t("specimen_definition_created"));
        queryClient.invalidateQueries({
          queryKey: ["specimenDefinitions", facilityId],
        });
        if (onSuccess) {
          onSuccess();
        } else {
          navigate({
            to: "/facility/$facilityId/settings/specimen_definitions",
            params: { facilityId },
            replace: true,
          });
        }
      },
    });

  const { mutate: updateSpecimenDefinition, isPending: isUpdating } =
    useMutation({
      mutationFn: mutate(specimenDefinitionApi.updateSpecimenDefinition, {
        pathParams: { facilityId, specimenSlug },
      }),
      onSuccess: (updated: SpecimenDefinitionRead) => {
        toast.success(t("specimen_definition_updated"));
        queryClient.invalidateQueries({
          queryKey: ["specimenDefinitions", facilityId],
        });
        if (onSuccess) {
          onSuccess();
        } else {
          navigate({
            to: "/facility/$facilityId/settings/specimen_definitions/$specimenSlug",
            params: { facilityId, specimenSlug: updated.slug },
            replace: true,
          });
        }
      },
    });

  const handleSubmit = (data: z.infer<typeof formSchema>) => {
    const quantity = data.collection?.quantity;
    const normalizedQuantity = quantity?.unit
      ? {
          unit: quantity.unit,
          value: wholeSpecimenQuantity(quantity.value) ?? quantity.value,
        }
      : null;
    const collection = data.collection
      ? {
          ...data.collection,
          quantity: normalizedQuantity,
        }
      : undefined;
    const payload: SpecimenDefinitionCreate = {
      ...data,
      collection:
        collection && Object.values(collection).some(Boolean) ? collection : {},
      patient_preparation:
        data.patient_preparation?.filter((item) => item && item.code) || [],
      type_tested: data.type_tested
        ? {
            ...data.type_tested,
            container: cleanContainerData(data.type_tested.container),
          }
        : undefined,
    };
    if (isEditMode) {
      updateSpecimenDefinition(payload);
    } else {
      createSpecimenDefinition(payload);
    }
  };

  return (
    <Page
      title={
        isEditMode
          ? t("update_specimen_definition")
          : t("create_specimen_definition")
      }
      hideTitleOnPage
    >
      <div className="container mx-auto max-w-3xl">
        <div className="mb-6">
          <h1 className="text-xl font-semibold text-gray-900">
            {isEditMode
              ? t("update_specimen_definition")
              : t("create_specimen_definition")}
          </h1>
        </div>
        <Form {...form}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              e.stopPropagation();
              form.handleSubmit(handleSubmit)();
            }}
            className="space-y-4"
          >
            <Card>
              <CardContent className="space-y-4 py-3">
                {/* Basic Information */}
                <div className="space-y-4">
                  <h3 className="text-lg font-medium">
                    {t("basic_information")}
                  </h3>
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <FormField
                      control={form.control}
                      name="title"
                      render={({ field }) => (
                        <FormItem className="flex flex-col">
                          <FormLabel aria-required>{t("title")}</FormLabel>
                          <FormControl>
                            <Input placeholder={t("title")} {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={form.control}
                      name="slug_value"
                      render={({ field }) => (
                        <FormItem className="flex flex-col">
                          <FormLabel aria-required>{t("slug")}</FormLabel>
                          <FormControl>
                            <Input
                              placeholder={t("unique_identifier")}
                              {...field}
                              onChange={(e) => {
                                const sanitizedValue = e.target.value
                                  .toLowerCase()
                                  .replace(/[^a-z0-9_-]/g, "");
                                form.setValue("slug_value", sanitizedValue, {
                                  shouldValidate: true,
                                });
                              }}
                            />
                          </FormControl>
                          <FormDescription>
                            {t("slug_format_message")}
                          </FormDescription>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <FormField
                      control={form.control}
                      name="status"
                      render={({ field }) => (
                        <FormItem className="flex flex-col">
                          <FormLabel aria-required>{t("status")}</FormLabel>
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
                              {Object.values(SpecimenDefinitionStatus).map(
                                (status) => (
                                  <SelectItem key={status} value={status}>
                                    {t(status)}
                                  </SelectItem>
                                ),
                              )}
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={form.control}
                      name="derived_from_uri"
                      render={({ field }) => (
                        <FormItem className="flex flex-col">
                          <FormLabel>{t("derived_from_uri")}</FormLabel>
                          <FormControl>
                            <Input placeholder={t("uri")} {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>

                  <FormField
                    control={form.control}
                    name="description"
                    render={({ field }) => (
                      <FormItem className="flex flex-col">
                        <FormLabel aria-required>{t("description")}</FormLabel>
                        <FormControl>
                          <Textarea placeholder={t("description")} {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                {/* Specimen Details */}
                <div className="space-y-4">
                  <h3 className="text-lg font-medium">
                    {t("specimen_details")}
                  </h3>
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <FormField
                      control={form.control}
                      name="type_collected"
                      render={({ field }) => (
                        <FormItem className="flex flex-col">
                          <FormLabel aria-required>
                            {t("type_collected")}
                          </FormLabel>
                          <FormControl>
                            <ValueSetSelect
                              {...field}
                              system="system-specimen_type-code"
                              placeholder={t("select_type_collected")}
                              onSelect={handleTypeCollectedSelect}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={form.control}
                      name="collection.code"
                      render={({ field }) => (
                        <CollectionCodeField
                          label={t("collection")}
                          system="system-specimen_collection_code"
                          placeholder={t("select_collection")}
                          value={field.value}
                          onChange={field.onChange}
                        />
                      )}
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                    <FormField
                      control={form.control}
                      name="collection.quantity"
                      render={({ field }) => (
                        <FormItem className="flex min-w-0 flex-col">
                          <FormLabel>{t("expected_quantity")}</FormLabel>
                          <FormControl>
                            <ComboboxQuantityInput
                              quantity={
                                field.value?.unit
                                  ? {
                                      value: field.value.value,
                                      unit: field.value.unit,
                                    }
                                  : undefined
                              }
                              onChange={field.onChange}
                              placeholder={t("quantity")}
                              unitValueSet="system-specimen-quantity-units"
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="collection.method"
                      render={({ field }) => (
                        <CollectionCodeField
                          label={t("collection_method")}
                          system="system-collection-method-code"
                          placeholder={t("select_method")}
                          value={field.value}
                          onChange={field.onChange}
                        />
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="collection.body_site"
                      render={({ field }) => (
                        <CollectionCodeField
                          label={t("body_site")}
                          system="system-body-site-observation"
                          placeholder={t("select_body_site")}
                          value={field.value}
                          onChange={field.onChange}
                        />
                      )}
                    />
                  </div>

                  <FormField
                    control={form.control}
                    name="patient_preparation"
                    render={() => (
                      <FormItem className="flex flex-col">
                        <FormLabel>{t("patient_preparation")}</FormLabel>
                        <div className="space-y-2">
                          {fields.map((field, index) => (
                            <div
                              key={field.id}
                              className="flex items-center gap-2"
                            >
                              <FormControl>
                                <ValueSetSelect
                                  system="system-prepare_patient_prior_specimen_code"
                                  placeholder={t("select_patient_preparation")}
                                  value={field}
                                  onSelect={(code) => {
                                    const current = form.getValues(
                                      "patient_preparation",
                                    );
                                    const isDuplicate = current.some(
                                      (prep, i) =>
                                        prep?.code === code.code && i !== index,
                                    );
                                    if (!isDuplicate) {
                                      update(index, code);
                                    } else {
                                      toast.error(
                                        t("duplicate_patient_preparation"),
                                      );
                                    }
                                  }}
                                />
                              </FormControl>
                              {fields.length > 0 && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  onClick={() => remove(index)}
                                  className="size-10"
                                >
                                  <XCircle className="size-5" />
                                </Button>
                              )}
                            </div>
                          ))}
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() =>
                              append({ code: "", display: "", system: "" })
                            }
                            className="w-full"
                          >
                            <PlusCircle className="mr-2 h-4 w-4" />
                            {t("add")}
                          </Button>
                        </div>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                {/* Type Tested Information */}
                <div className="space-y-4 rounded-md border bg-gray-50 px-2 py-4">
                  <h3 className="text-base font-medium">
                    {t("type_tested_information")}
                  </h3>

                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <FormField
                      control={form.control}
                      name="type_tested.is_derived"
                      render={({ field }) => (
                        <FormItem className="flex flex-row items-center justify-between border p-2 rounded-md">
                          <div className="space-y-0.5">
                            <FormLabel>{t("is_derived")}</FormLabel>
                          </div>
                          <FormControl>
                            <Switch
                              checked={field.value || false}
                              onCheckedChange={field.onChange}
                            />
                          </FormControl>
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="type_tested.single_use"
                      render={({ field }) => (
                        <FormItem className="flex flex-row items-center justify-between border p-2 rounded-md">
                          <div className="space-y-0.5">
                            <FormLabel>{t("single_use")}</FormLabel>
                          </div>
                          <FormControl>
                            <Switch
                              checked={field.value || false}
                              onCheckedChange={field.onChange}
                            />
                          </FormControl>
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={form.control}
                      name="type_tested.preference"
                      render={({ field }) => (
                        <FormItem className="flex flex-col">
                          <FormLabel>{t("preference")}</FormLabel>
                          <Select
                            onValueChange={field.onChange}
                            defaultValue={field.value}
                          >
                            <FormControl>
                              <SelectTrigger ref={field.ref}>
                                <SelectValue
                                  placeholder={t("select_preference")}
                                />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              <SelectItem value="preferred">
                                {t("preferred")}
                              </SelectItem>
                              <SelectItem value="alternate">
                                {t("alternate")}
                              </SelectItem>
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <div>
                      <FormField
                        control={form.control}
                        name="type_tested.retention_time"
                        render={({ field }) => (
                          <FormItem className="flex flex-col">
                            <FormLabel>{t("retention_time")}</FormLabel>
                            <FormControl>
                              <ComboboxQuantityInput
                                quantity={
                                  field.value
                                    ? {
                                        value: field.value.value,
                                        unit: field.value.unit,
                                      }
                                    : null
                                }
                                onChange={field.onChange}
                                placeholder={t("enter_retention_time")}
                                unitValueSet="system-time-units"
                                defaultUnit={RETENTION_TIME_UNIT}
                              />
                            </FormControl>
                          </FormItem>
                        )}
                      />
                      <FormMessage>
                        {
                          form.formState.errors.type_tested?.retention_time
                            ?.value?.message
                        }
                      </FormMessage>
                    </div>

                    <FormField
                      control={form.control}
                      name="type_tested.requirement"
                      render={({ field }) => (
                        <FormItem className="flex flex-col">
                          <FormLabel>{t("requirement")}</FormLabel>
                          <FormControl>
                            <Textarea
                              placeholder={t("requirement")}
                              {...field}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>

                  <div className="space-y-4 rounded-md border bg-gray-50 shadow-sm p-2">
                    <h4 className="text-sm font-medium">
                      {t("container_information")}
                    </h4>
                    <FormField
                      control={form.control}
                      name="type_tested.container.description"
                      render={({ field }) => (
                        <FormItem className="flex flex-col">
                          <FormLabel>{t("description")}</FormLabel>
                          <FormControl>
                            <Textarea
                              placeholder={t("description")}
                              {...field}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      <div className="space-y-4">
                        <FormField
                          control={form.control}
                          name="type_tested.container.cap"
                          render={({ field }) => (
                            <FormItem className="flex flex-col">
                              <FormLabel>{t("cap")}</FormLabel>
                              <FormControl>
                                <ValueSetSelect
                                  {...field}
                                  system="system-container_cap-code"
                                  placeholder={t("select_cap")}
                                  onSelect={handleCapTypeSelect}
                                />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                      </div>
                      <div className="space-y-4">
                        <FormField
                          control={form.control}
                          name="type_tested.container.capacity"
                          render={({ field }) => (
                            <FormItem className="flex flex-col">
                              <FormLabel>{t("capacity")}</FormLabel>
                              <FormControl>
                                <ComboboxQuantityInput
                                  quantity={
                                    field.value
                                      ? {
                                          value: field.value.value,
                                          unit: field.value.unit,
                                        }
                                      : undefined
                                  }
                                  onChange={field.onChange}
                                  placeholder={t("enter_capacity")}
                                  unitValueSet="system-specimen-quantity-units"
                                />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                      </div>
                    </div>

                    <div className="space-y-4">
                      <div className="flex flex-col gap-2">
                        <FormLabel>{t("minimum_volume")}</FormLabel>
                        <Tabs
                          className="w-full"
                          defaultValue={
                            form.watch(
                              "type_tested.container.minimum_volume.quantity",
                            )
                              ? "quantity"
                              : "text"
                          }
                        >
                          <TabsList className="grid w-full grid-cols-2">
                            <TabsTrigger value="quantity">
                              {t("quantity")}
                            </TabsTrigger>
                            <TabsTrigger value="text">{t("text")}</TabsTrigger>
                          </TabsList>
                          <TabsContent value="quantity">
                            <FormField
                              control={form.control}
                              name="type_tested.container.minimum_volume.quantity"
                              render={({ field }) => (
                                <FormItem className="flex flex-col">
                                  <FormControl>
                                    <ComboboxQuantityInput
                                      quantity={
                                        field.value
                                          ? {
                                              value: field.value.value,
                                              unit: field.value.unit,
                                            }
                                          : undefined
                                      }
                                      onChange={(value) => {
                                        field.onChange(value);
                                        form.setValue(
                                          "type_tested.container.minimum_volume.string",
                                          undefined,
                                        );
                                      }}
                                      placeholder={t("enter_minimum_volume")}
                                      unitValueSet="system-specimen-quantity-units"
                                    />
                                  </FormControl>
                                  <FormMessage />
                                </FormItem>
                              )}
                            />
                          </TabsContent>
                          <TabsContent value="text">
                            <FormField
                              control={form.control}
                              name="type_tested.container.minimum_volume.string"
                              render={({ field }) => (
                                <FormItem className="flex flex-col">
                                  <FormControl>
                                    <Input
                                      placeholder={t("enter_minimum_volume")}
                                      {...field}
                                      onChange={(e) => {
                                        field.onChange(e.target.value);
                                        form.setValue(
                                          "type_tested.container.minimum_volume.quantity",
                                          undefined,
                                        );
                                      }}
                                    />
                                  </FormControl>
                                  <FormMessage />
                                </FormItem>
                              )}
                            />
                          </TabsContent>
                        </Tabs>
                      </div>
                    </div>
                    <FormField
                      control={form.control}
                      name="type_tested.container.preparation"
                      render={({ field }) => (
                        <FormItem className="flex flex-col">
                          <FormLabel>{t("preparation")}</FormLabel>
                          <FormControl>
                            <Textarea
                              placeholder={t("preparation")}
                              {...field}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>
                </div>
              </CardContent>
            </Card>

            <div className="flex justify-end gap-3">
              <Button type="button" variant="outline" onClick={onCancel}>
                {t("cancel")}
              </Button>
              <Button type="submit" disabled={isCreating || isUpdating}>
                {t("save")}
              </Button>
            </div>
          </form>
        </Form>
      </div>
    </Page>
  );
}
