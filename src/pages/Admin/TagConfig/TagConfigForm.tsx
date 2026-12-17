import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useEffect, useId, useState } from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { z } from "zod";

import CareIcon from "@/CAREUI/icons/CareIcon";
import RoleOrgSelector from "@/components/Common/RoleOrgSelector";
import {
  MAX_TAG_EXPIRY_DAYS,
  compactExpiryOffset,
  hasExpiryOffset,
  isExpiryOffsetTooLong,
} from "@/components/Tags/tagExpiry";
import { TagExpiryOffsetInput } from "@/components/Tags/TagExpiryOffsetInput";
import FacilityOrganizationTreeSelect from "@/pages/Facility/settings/organizations/components/FacilityOrganizationTreeSelect";

import { Badge } from "@/components/ui/badge";

import { Button } from "@/components/ui/button";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetBody,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";

const TAG_COLORS = [
  "#B91C1C", // Red
  "#C2410C", // Orange
  "#A16207", // Amber
  "#15803D", // Green
  "#0F766E", // Teal
  "#1D4ED8", // Blue
  "#7E22CE", // Purple
  "#BE185D", // Pink
  "#0E7490", // Cyan
  "#4D7C0F", // Lime
] as const;

import {
  TagCategory,
  TagConfigRequest,
  TagResource,
  TagStatus,
} from "@/types/emr/tagConfig/tagConfig";
import tagConfigApi from "@/types/emr/tagConfig/tagConfigApi";
import mutate from "@/Utils/request/mutate";
import query from "@/Utils/request/query";

interface TagConfigFormProps {
  title: string;
  trigger: ReactNode;
  configId?: string;
  parentId?: string;
  facilityId?: string;
  onSuccess?: () => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export default function TagConfigForm({
  title,
  trigger,
  configId,
  parentId,
  facilityId,
  onSuccess,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
}: TagConfigFormProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const isEditing = Boolean(configId);
  const isCreatingChild = Boolean(parentId);
  const expiryFieldId = useId();

  const [internalOpen, setInternalOpen] = useState(false);
  const isControlled =
    controlledOpen !== undefined && controlledOnOpenChange !== undefined;
  const open = isControlled ? controlledOpen : internalOpen;
  const onOpenChange = isControlled ? controlledOnOpenChange : setInternalOpen;

  const handleSuccess = () => {
    onSuccess?.();
    if (!isControlled) {
      setInternalOpen(false);
    }
  };

  const tagConfigSchema = z
    .object({
      display: z.string().trim().min(1, t("field_required")),
      category: z.enum(TagCategory, {
        error: t("field_required"),
      }),
      description: z.string().trim().optional(),
      priority: z.number().min(0, t("priority_non_negative")),
      status: z.enum(TagStatus, {
        error: t("field_required"),
      }),
      resource: z.enum(TagResource, {
        error: t("field_required"),
      }),
      facility_organization: z.string().nullable(),
      organization: z.string().nullable(),
      color: z.string().optional(),
      autoset_expiry: z.boolean(),
      modification_allowed: z.boolean(),
      expiry_offset: z.object({
        days: z.number().int().min(0).optional(),
        hours: z.number().int().min(0).optional(),
        minutes: z.number().int().min(0).optional(),
        seconds: z.number().int().min(0).optional(),
      }),
    })
    .refine(
      (data) => !data.autoset_expiry || hasExpiryOffset(data.expiry_offset),
      {
        path: ["expiry_offset"],
        message: t("tag_expiry_offset_required"),
      },
    )
    .refine(
      (data) =>
        !data.autoset_expiry || !isExpiryOffsetTooLong(data.expiry_offset),
      {
        path: ["expiry_offset"],
        message: t("tag_expiry_offset_too_long", { days: MAX_TAG_EXPIRY_DAYS }),
      },
    );

  type TagConfigFormValues = z.infer<typeof tagConfigSchema>;

  // Fetch parent tag data when creating a child
  const { data: parentTag } = useQuery({
    queryKey: ["tagConfig", parentId, facilityId],
    queryFn: query(tagConfigApi.retrieve, {
      pathParams: { external_id: parentId! },
      queryParams: facilityId ? { facility: facilityId } : undefined,
    }),
    enabled: open && isCreatingChild,
  });

  const form = useForm<TagConfigFormValues>({
    resolver: zodResolver(tagConfigSchema),
    defaultValues: {
      display: "",
      category: parentTag?.category || TagCategory.CLINICAL,
      description: "",
      priority: parentTag?.priority || 100,
      status: TagStatus.ACTIVE,
      resource: parentTag?.resource || TagResource.PATIENT,
      facility_organization: null,
      organization: null,
      color: "",
      autoset_expiry: false,
      modification_allowed: false,
      expiry_offset: {},
    },
  });

  // Fetch existing config data when editing
  const {
    data: existingConfig,
    isLoading: isLoadingConfig,
    isError: isExistingConfigError,
    refetch: refetchExistingConfig,
  } = useQuery({
    queryKey: ["tagConfig", configId, facilityId],
    queryFn: query(tagConfigApi.retrieve, {
      pathParams: { external_id: configId! },
      queryParams: facilityId ? { facility: facilityId } : undefined,
    }),
    enabled: open && isEditing,
  });

  // Populate form when editing data is loaded. The form stays mounted while
  // the sheet is closed, so opening it refetches the shared tag config query;
  // don't let that refetch overwrite what the user has already typed.
  useEffect(() => {
    if (existingConfig && isEditing && !form.formState.isDirty) {
      form.reset({
        display: existingConfig.display,
        category: existingConfig.category,
        description: existingConfig.description || "",
        priority: existingConfig.priority,
        status: existingConfig.status,
        resource: existingConfig.resource,
        facility_organization: existingConfig.facility_organization?.id ?? null,
        organization: existingConfig.organization?.id ?? null,
        color:
          typeof existingConfig.metadata?.color === "string"
            ? existingConfig.metadata.color
            : "",
        autoset_expiry: !!existingConfig.expiry_metadata?.autoset_expiry,
        modification_allowed:
          !!existingConfig.expiry_metadata?.modification_allowed,
        expiry_offset: existingConfig.expiry_metadata?.expiry_offset ?? {},
      });
    }
  }, [existingConfig, isEditing, form]);

  // Update form when parent tag data is loaded
  useEffect(() => {
    if (parentTag && isCreatingChild) {
      form.reset({
        display: "",
        category: parentTag.category,
        description: "",
        priority: parentTag.priority,
        status: TagStatus.ACTIVE,
        resource: parentTag.resource,
        facility_organization: null,
        organization: null,
        color: "",
        autoset_expiry: false,
        modification_allowed: false,
        expiry_offset: {},
      });
    }
  }, [parentTag, isCreatingChild, form]);

  useEffect(() => {
    if (!open) {
      form.reset();
    }
  }, [open, form]);

  const createMutation = useMutation({
    mutationFn: mutate(tagConfigApi.create, {
      queryParams: facilityId ? { facility: facilityId } : undefined,
    }),
    onSuccess: () => {
      toast.success(t("tag_config_created_successfully"));
      queryClient.invalidateQueries({ queryKey: ["tagConfig"] });
      if (parentId) {
        queryClient.invalidateQueries({
          queryKey: ["tagConfig", "children", parentId],
        });
      }
      handleSuccess();
    },
  });

  const updateMutation = useMutation({
    mutationFn: mutate(tagConfigApi.update, {
      pathParams: { external_id: configId! },
      queryParams: facilityId ? { facility: facilityId } : undefined,
    }),
    onSuccess: () => {
      toast.success(t("tag_config_updated_successfully"));
      queryClient.invalidateQueries({ queryKey: ["tagConfig"] });
      handleSuccess();
    },
  });

  const onSubmit = (data: TagConfigFormValues) => {
    // Do not update a tag until its existing details have loaded successfully.
    if (isEditing && !existingConfig) {
      return;
    }

    const payload: TagConfigRequest = {
      display: data.display,
      category: data.category,
      description: data.description || "",
      priority: data.priority,
      status: data.status,
      resource: data.resource,
      metadata: data.color ? { color: data.color } : {},
      expiry_metadata: {
        autoset_expiry: data.autoset_expiry,
        modification_allowed: data.modification_allowed,
        ...(data.autoset_expiry && {
          expiry_offset: compactExpiryOffset(data.expiry_offset),
        }),
      },
      ...(isEditing
        ? { parent: existingConfig?.parent?.id ?? null }
        : parentId
          ? { parent: parentId }
          : {}),
      ...(facilityId && { facility: facilityId }),
      facility_organization: data.facility_organization,
      organization: data.organization,
    };

    if (isEditing) {
      updateMutation.mutate(payload);
    } else {
      createMutation.mutate(payload);
    }
  };

  const isEditConfigReady =
    !isEditing || (Boolean(existingConfig) && !isExistingConfigError);
  const isSaving = createMutation.isPending || updateMutation.isPending;
  const isLoading = isLoadingConfig || isSaving;
  const isFormDisabled = isLoading || (isEditing && !isEditConfigReady);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetTrigger asChild>{trigger}</SheetTrigger>
      <SheetContent className="overflow-hidden">
        <SheetHeader>
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription className="sr-only">
            {configId
              ? t("edit_tag_config")
              : t("manage_tag_config_description")}
          </SheetDescription>
        </SheetHeader>
        <Form {...form}>
          <form
            onSubmit={form.handleSubmit(onSubmit)}
            className="flex flex-col flex-1 min-h-0"
          >
            <SheetBody>
              <div className="space-y-6">
                {isEditing && isExistingConfigError && (
                  <div className="rounded-md border border-destructive/30 bg-destructive/5 p-4 space-y-3">
                    <p className="text-sm text-destructive">
                      {t("something_went_wrong")}
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => refetchExistingConfig()}
                    >
                      {t("retry")}
                    </Button>
                  </div>
                )}
                <FormField
                  control={form.control}
                  name="display"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel aria-required>{t("display_name")}</FormLabel>
                      <FormControl>
                        <Input
                          placeholder={t("enter_display_name")}
                          {...field}
                          disabled={isFormDisabled}
                          autoFocus
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="category"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t("category")}</FormLabel>
                      <Select
                        onValueChange={field.onChange}
                        value={field.value}
                        disabled={isFormDisabled}
                      >
                        <FormControl>
                          <SelectTrigger className="capitalize" ref={field.ref}>
                            <SelectValue placeholder={t("select_category")}>
                              {t(field.value)}
                            </SelectValue>
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent className="capitalize">
                          {Object.values(TagCategory).map((category) => (
                            <SelectItem key={category} value={category}>
                              {t(category)}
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
                  name="resource"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t("resource")}</FormLabel>
                      <Select
                        onValueChange={field.onChange}
                        value={field.value}
                        disabled={
                          isFormDisabled || isEditing || isCreatingChild
                        }
                      >
                        <FormControl>
                          <SelectTrigger ref={field.ref}>
                            <SelectValue placeholder={t("select_resource")}>
                              {t(field.value)}
                            </SelectValue>
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {Object.values(TagResource).map((resource) => (
                            <SelectItem key={resource} value={resource}>
                              {t(resource)}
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
                  name="priority"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t("priority")}</FormLabel>
                      <FormControl>
                        <Input
                          type="number"
                          placeholder={t("enter_priority")}
                          {...field}
                          onChange={(e) =>
                            field.onChange(parseInt(e.target.value) || 0)
                          }
                          disabled={isFormDisabled}
                        />
                      </FormControl>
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
                        value={field.value}
                        disabled={isFormDisabled}
                      >
                        <FormControl>
                          <SelectTrigger ref={field.ref}>
                            <SelectValue placeholder={t("select_status")}>
                              {t(field.value)}
                            </SelectValue>
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {Object.values(TagStatus).map((status) => (
                            <SelectItem key={status} value={status}>
                              {t(status)}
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
                  name="description"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t("description")}</FormLabel>
                      <FormControl>
                        <Textarea
                          placeholder={t("enter_description")}
                          {...field}
                          disabled={isFormDisabled}
                          rows={3}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="color"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t("color")}</FormLabel>
                      <FormControl>
                        <input
                          type="hidden"
                          {...field}
                          value={field.value || ""}
                        />
                      </FormControl>
                      <div className="flex flex-col min-w-0 gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="w-full"
                          onClick={() => {
                            const others = TAG_COLORS.filter(
                              (c) => c !== field.value,
                            );
                            field.onChange(
                              others[Math.floor(Math.random() * others.length)],
                            );
                          }}
                          disabled={isFormDisabled}
                        >
                          <CareIcon icon="l-shuffle" className="size-4" />
                          {field.value ? t("shuffle_color") : t("assign_color")}
                        </Button>
                        {field.value && (
                          <div className="flex items-center min-w-0 gap-2">
                            <Badge
                              style={{
                                color: field.value,
                                backgroundColor: field.value + "18",
                                borderColor: field.value + "40",
                              }}
                              className="min-w-0 capitalize wrap-break-word whitespace-normal"
                            >
                              {form.watch("display") || t("preview")}
                            </Badge>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="size-7 shrink-0 text-muted-foreground"
                              onClick={() => field.onChange("")}
                              disabled={isFormDisabled}
                            >
                              <CareIcon icon="l-times" className="size-4" />
                            </Button>
                          </div>
                        )}
                      </div>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FieldSet>
                  <FieldLegend>{t("expiry")}</FieldLegend>
                  <FieldGroup className="gap-4">
                    <FormField
                      control={form.control}
                      name="autoset_expiry"
                      render={({ field }) => (
                        <Field orientation="horizontal">
                          <FieldContent>
                            <FieldLabel htmlFor={`${expiryFieldId}-autoset`}>
                              {t("tag_autoset_expiry")}
                            </FieldLabel>
                            <FieldDescription>
                              {t("tag_autoset_expiry_help")}
                            </FieldDescription>
                          </FieldContent>
                          <Switch
                            id={`${expiryFieldId}-autoset`}
                            checked={field.value}
                            onCheckedChange={field.onChange}
                            disabled={isFormDisabled}
                          />
                        </Field>
                      )}
                    />
                    {form.watch("autoset_expiry") && (
                      <FormField
                        control={form.control}
                        name="expiry_offset"
                        render={({ field, fieldState }) => (
                          <FieldSet
                            className="gap-2"
                            data-invalid={!!fieldState.error}
                          >
                            <FieldLegend variant="label">
                              {t("tag_expiry_after")}
                            </FieldLegend>
                            <TagExpiryOffsetInput
                              value={field.value}
                              onChange={field.onChange}
                              disabled={isFormDisabled}
                            />
                            <FieldError errors={[fieldState.error]} />
                          </FieldSet>
                        )}
                      />
                    )}
                    <FormField
                      control={form.control}
                      name="modification_allowed"
                      render={({ field }) => (
                        <Field orientation="horizontal">
                          <FieldContent>
                            <FieldLabel
                              htmlFor={`${expiryFieldId}-modification`}
                            >
                              {t("tag_expiry_modification_allowed")}
                            </FieldLabel>
                            <FieldDescription>
                              {t("tag_expiry_modification_allowed_help")}
                            </FieldDescription>
                          </FieldContent>
                          <Switch
                            id={`${expiryFieldId}-modification`}
                            checked={field.value}
                            onCheckedChange={field.onChange}
                            disabled={isFormDisabled}
                          />
                        </Field>
                      )}
                    />
                  </FieldGroup>
                </FieldSet>

                {facilityId ? (
                  <FormField
                    control={form.control}
                    name="facility_organization"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Facility Organisation</FormLabel>
                        <FormControl>
                          <FacilityOrganizationTreeSelect
                            facilityId={facilityId}
                            disabled={isFormDisabled}
                            value={field.value ? [field.value] : null}
                            onChange={(value: string[] | null) => {
                              field.onChange(value?.[0] || null);
                            }}
                            knownOrganizations={
                              existingConfig?.facility_organization
                                ? [existingConfig.facility_organization]
                                : []
                            }
                            singleSelection={true}
                            optional={true}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                ) : (
                  <FormField
                    control={form.control}
                    name="organization"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Organization</FormLabel>
                        <FormControl>
                          <RoleOrgSelector
                            key={
                              existingConfig?.organization?.id ??
                              "organization-loading"
                            }
                            value={field.value ? [field.value] : null}
                            disabled={isFormDisabled}
                            onChange={(value: string[] | null) => {
                              field.onChange(value?.[0] || null);
                            }}
                            currentOrganizations={
                              existingConfig?.organization
                                ? [existingConfig.organization]
                                : []
                            }
                            singleSelection={true}
                            optional={true}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                )}

                {/* Add parent tag info when creating a child */}
                {isCreatingChild && parentTag && (
                  <div className="p-4 border border-blue-100 rounded-lg bg-blue-50">
                    <div className="flex items-center gap-2 text-sm text-blue-800">
                      <CareIcon icon="l-info-circle" className="size-4" />
                      <span>
                        {t("creating_child_tag_for")}{" "}
                        <strong>{parentTag.display}</strong>
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 mt-2 text-sm text-blue-700">
                      <div>
                        <span className="font-medium">{t("category")}:</span>{" "}
                        {t(parentTag.category)}
                      </div>
                      <div>
                        <span className="font-medium">{t("resource")}:</span>{" "}
                        {t(parentTag.resource)}
                      </div>
                      <div>
                        <span className="font-medium">{t("priority")}:</span>{" "}
                        {parentTag.priority}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </SheetBody>
            <SheetFooter>
              <SheetClose asChild>
                <Button type="button" variant="outline" disabled={isSaving}>
                  {t("cancel")}
                </Button>
              </SheetClose>
              <Button
                type="submit"
                disabled={
                  isFormDisabled ||
                  !isEditConfigReady ||
                  !form.formState.isDirty
                }
              >
                {isSaving
                  ? t("saving")
                  : isEditing
                    ? t("update_tag_config")
                    : t("create_tag_config")}
              </Button>
            </SheetFooter>
          </form>
        </Form>
      </SheetContent>
    </Sheet>
  );
}
