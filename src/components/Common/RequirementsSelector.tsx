import {
  ChevronDown,
  ExternalLinkIcon,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Sheet, SheetBody, SheetContent } from "@/components/ui/sheet";

import { FormSkeleton } from "@/components/Common/SkeletonLoading";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import useBreakpoints from "@/hooks/useBreakpoints";
import { HrefLink } from "@/lib/router/HrefLink";
import { cn } from "@/lib/utils";

type RequirementItem = {
  value: string;
  label: string;
  link?: string;
  details: {
    label: string;
    value?: string | undefined;
  }[];
};

interface RequirementsSelectorProps {
  title: string;
  description?: string;
  value: RequirementItem[];
  onChange: (value: RequirementItem[]) => void;
  options: RequirementItem[];
  isLoading: boolean;
  placeholder: string;
  onSearch?: (query: string) => void;
  customSelector?: React.ReactNode;
  canCreate?: boolean;
  createForm?: (onSuccess: () => void, onCancel: () => void) => React.ReactNode;
  allowDuplicate?: boolean;
  triggerBtnClassName?: string;
}

function SelectedItemCard({
  title,
  link,
  details,
  onRemove,
}: {
  title: string;
  link?: string;
  details: { label: string; value?: string | undefined }[];
  onRemove: () => void;
}) {
  return (
    <div className="w-full flex flex-row justify-between rounded-sm border border-gray-200 bg-white px-2 py-1">
      <div className="flex flex-col gap-1 grow-1 self-center">
        <div className="flex items-center gap-1">
          <p className="my-px font-medium text-sm text-gray-900">{title}</p>
          {link && (
            <HrefLink href={link} className="text-gray-900">
              <ExternalLinkIcon className="size-3" />
            </HrefLink>
          )}
        </div>
        {details.length > 0 && (
          <div className="grid grid-cols-1 gap-1 md:grid-cols-2">
            {details.map(({ label, value }, index) => (
              <div key={index} className="flex text-sm">
                <span className="text-gray-500">{label}: </span>
                <span className="ml-1 text-gray-900">{value}</span>
              </div>
            ))}
          </div>
        )}
      </div>
      <Button
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onRemove();
        }}
        className="p-0! py-0! cursor-pointer hover:bg-transparent"
        variant="ghost"
      >
        <Trash2 className="size-4 text-gray-500" />
      </Button>
    </div>
  );
}

function SmallSelectedItemCard({
  title,
  onRemove,
}: {
  title: string;
  onRemove: () => void;
}) {
  return (
    <div className="flex items-center gap-2 rounded-full border border-gray-200 bg-white px-3 py-1.5">
      <span className="text-sm font-medium text-nowrap truncate max-w-[100px] sm:max-w-none">
        {title}
      </span>
      <Button
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onRemove();
        }}
        className="h-5 w-5 rounded-full p-0"
        variant="ghost"
      >
        <X className="size-3" />
      </Button>
    </div>
  );
}

interface RequirementsContentProps {
  value: RequirementItem[];
  options: RequirementItem[];
  isLoading: boolean;
  onSearch?: (query: string) => void;
  customSelector?: React.ReactNode;
  canCreate?: boolean;
  isCreateSheetOpen: boolean;
  setIsCreateSheetOpen: React.Dispatch<React.SetStateAction<boolean>>;
  createForm?: (onSuccess: () => void, onCancel: () => void) => React.ReactNode;
  allowDuplicate?: boolean;
  removeItem: (index: number) => void;
  addOption: (option: RequirementItem) => void;
}

function RequirementsContent({
  value,
  options,
  isLoading,
  onSearch,
  customSelector,
  canCreate,
  isCreateSheetOpen,
  setIsCreateSheetOpen,
  createForm,
  allowDuplicate = false,
  removeItem,
  addOption,
}: RequirementsContentProps) {
  const { t } = useTranslation();

  if (customSelector) {
    return <div className="flex min-h-0 flex-1 flex-col">{customSelector}</div>;
  }

  return (
    <>
      <Command filter={() => 1}>
        {value.length > 0 && (
          <div className="flex flex-nowrap sm:flex-wrap border-b gap-2 p-1.5 overflow-x-auto shrink-0 sm:max-h-28">
            {value.map((item, index) => (
              <SmallSelectedItemCard
                key={`${item.value}-${index}`}
                title={item.label}
                onRemove={() => removeItem(index)}
              />
            ))}
          </div>
        )}
        {canCreate && (
          <div className="p-2 border-b">
            <Button
              type="button"
              variant="outline"
              className="w-full justify-start gap-2"
              onClick={() => setIsCreateSheetOpen(true)}
              size="sm"
              aria-haspopup="dialog"
              aria-expanded={isCreateSheetOpen}
            >
              <Plus className="size-4" />
              {t("create_new")}
            </Button>
          </div>
        )}
        <CommandInput
          placeholder={t("search")}
          aria-label={t("search")}
          onValueChange={onSearch}
          wrapperClassName="border-b border-gray-100 p-2 shadow-xs md:pt-2"
          className="text-base sm:text-sm"
        />
        <CommandList className="max-h-[50dvh] lg:max-h-[40dvh] scrollbar-gutter-auto">
          {isLoading ? (
            <div className="p-2">
              <FormSkeleton rows={3} />
            </div>
          ) : (
            <CommandEmpty className="text-center font-medium">
              <Card className="flex flex-col items-center justify-center p-8 text-center border-none shadow-none ">
                <div className="rounded-full bg-primary/10 p-3 mb-2">
                  <Search className="size-4 text-primary" />
                </div>
                <p className="text-sm sm:text-base font-medium text-gray-500">
                  {t("no_results_found")}
                </p>
              </Card>
            </CommandEmpty>
          )}
          <CommandGroup>
            {isLoading ? (
              <div className="p-2">
                <FormSkeleton rows={5} />
              </div>
            ) : (
              <div>
                {options.map((option) => {
                  const isSelected = value.some(
                    (item) => item.value === option.value,
                  );
                  const showPlusButton = allowDuplicate || !isSelected;

                  return (
                    <CommandItem
                      key={option.value}
                      value={option.label}
                      onSelect={() => addOption(option)}
                      className="flex cursor-pointer items-center justify-between rounded-md px-2 [&>svg:last-child]:hidden"
                    >
                      <span className="min-w-0 flex-1">{option.label}</span>
                      {showPlusButton && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="ml-auto h-8 w-8 shrink-0 p-0"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            addOption(option);
                          }}
                        >
                          <Plus className="size-4" />
                        </Button>
                      )}
                    </CommandItem>
                  );
                })}
              </div>
            )}
          </CommandGroup>
        </CommandList>
      </Command>
      {canCreate && (
        <Sheet open={isCreateSheetOpen} onOpenChange={setIsCreateSheetOpen}>
          <SheetContent size="lg" showCloseButton>
            <SheetBody className="py-0">
              {createForm?.(
                () => setIsCreateSheetOpen(false),
                () => setIsCreateSheetOpen(false),
              )}
            </SheetBody>
          </SheetContent>
        </Sheet>
      )}
    </>
  );
}

export default function RequirementsSelector({
  title,
  description,
  value = [],
  onChange,
  options,
  isLoading,
  placeholder,
  onSearch,
  customSelector,
  canCreate,
  createForm,
  allowDuplicate = false,
  triggerBtnClassName,
}: RequirementsSelectorProps) {
  const [isOpen, setIsOpen] = React.useState(false);
  const [isCreateSheetOpen, setIsCreateSheetOpen] = React.useState(false);
  const isMobile = useBreakpoints({ default: true, sm: false });
  const { t } = useTranslation();

  const addOption = (option: RequirementItem) => {
    if (!allowDuplicate && !customSelector) {
      const isDuplicate = value.some((item) => item.value === option.value);
      if (isDuplicate) {
        return;
      }
    }
    onChange([...value, option]);
  };

  const removeItem = (index: number) => {
    const newValue = [...value];
    newValue.splice(index, 1);
    onChange(newValue);
  };

  const renderTriggerButton = (
    <Button
      type="button"
      variant="outline"
      role="combobox"
      aria-expanded={isOpen}
      className={cn("w-full justify-between", triggerBtnClassName)}
    >
      <div className="flex items-center gap-2 truncate">
        {value.length === 0 ? (
          <span>{placeholder}</span>
        ) : (
          <span className="flex items-center gap-2">
            <span className="font-medium">{value.length}</span>
            {t("items_selected")}
          </span>
        )}
      </div>
      <ChevronDown className="ml-2 size-4 shrink-0 opacity-50" />
    </Button>
  );

  return isMobile ? (
    <Drawer open={isOpen} onOpenChange={setIsOpen}>
      <div className="flex flex-col gap-3">
        <DrawerTrigger asChild>{renderTriggerButton}</DrawerTrigger>

        {value.length > 0 && (
          <div className="flex flex-col gap-2">
            {value.map((item, index) => (
              <SelectedItemCard
                key={`${item.value}-${index}`}
                title={item.label}
                link={item.link}
                details={item.details || []}
                onRemove={() => removeItem(index)}
              />
            ))}
          </div>
        )}
      </div>

      <DrawerContent
        {...(!description && { "aria-describedby": undefined })}
        height="fixed"
        className="p-1.5"
      >
        <DrawerHeader showCloseButton>
          <DrawerTitle className="mt-2">{title}</DrawerTitle>
          {description && <DrawerDescription>{description}</DrawerDescription>}
        </DrawerHeader>
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]">
          <RequirementsContent
            value={value}
            options={options}
            isLoading={isLoading}
            onSearch={onSearch}
            customSelector={customSelector}
            canCreate={canCreate}
            isCreateSheetOpen={isCreateSheetOpen}
            setIsCreateSheetOpen={setIsCreateSheetOpen}
            createForm={createForm}
            allowDuplicate={allowDuplicate}
            removeItem={removeItem}
            addOption={addOption}
          />
        </div>
      </DrawerContent>
    </Drawer>
  ) : (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <div className="flex flex-col gap-3">
        <PopoverTrigger asChild>{renderTriggerButton}</PopoverTrigger>

        {value.length > 0 && (
          <div className="flex flex-col gap-2">
            {value.map((item, index) => (
              <SelectedItemCard
                key={`${item.value}-${index}`}
                title={item.label}
                link={item.link}
                details={item.details || []}
                onRemove={() => removeItem(index)}
              />
            ))}
          </div>
        )}
      </div>

      <PopoverContent className="w-[var(--anchor-width)] gap-0 p-0">
        <div className="flex flex-col border-b px-3 py-2">
          {description && <p className="mt-1.5 text-sm">{description}</p>}
        </div>
        <RequirementsContent
          value={value}
          options={options}
          isLoading={isLoading}
          onSearch={onSearch}
          customSelector={customSelector}
          canCreate={canCreate}
          isCreateSheetOpen={isCreateSheetOpen}
          setIsCreateSheetOpen={setIsCreateSheetOpen}
          createForm={createForm}
          allowDuplicate={allowDuplicate}
          removeItem={removeItem}
          addOption={addOption}
        />
      </PopoverContent>
    </Popover>
  );
}
