import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command";
import { useCallback, useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";

import { PatientSearchDialog } from "@/components/Patient/PatientSearchDialog";
import actionsJson from "@/config/keyboardShortcuts.json";
import { useShortcuts } from "@/context/ShortcutContext";
import { useCurrentFacilitySilently } from "@/pages/Facility/utils/useCurrentFacility";
import {
  formatKeyboardShortcut,
  getCommandDialogActionIds,
  shortcutActionHandler,
} from "@/Utils/keyboardShortcutUtils";
import { expandShortcutContext } from "@/Utils/shortcutUtils";

interface ActionItem {
  id: string;
  label: string;
  shortcut?: string;
  icon?: React.ReactNode;
  disabled?: boolean;
  permission?: string;
}

interface ActionGroup {
  group: string;
  items: ActionItem[];
}

interface ShortcutCommandDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trigger?: React.ReactNode;
}

export function ShortcutCommandDialog({
  open,
  onOpenChange,
  trigger,
}: ShortcutCommandDialogProps) {
  const { t } = useTranslation();
  const { subContext } = useShortcuts();
  const { facilityId } = useCurrentFacilitySilently();

  const facilityActions: ActionGroup[] = useMemo(() => {
    const allContexts = expandShortcutContext(subContext || "");
    const contextsToSearch = [
      ...(subContext?.includes("-global") ? [] : ["global"]),
      ...allContexts,
    ];

    const actionGroups: ActionGroup[] = [];
    const available = getCommandDialogActionIds();

    contextsToSearch.forEach((context) => {
      const contextActions = actionsJson[context as keyof typeof actionsJson];

      if (!contextActions || contextActions.length === 0) return;

      const items: ActionItem[] = contextActions
        .filter((action) => {
          if (action.action === "show-shortcuts") {
            return false;
          }

          // Only include actions that can run from here right now
          return available.has(action.action);
        })
        .map((action) => ({
          id: action.action,
          label: action.description,
          shortcut: formatKeyboardShortcut(action.key),
        }));

      if (items.length > 0) {
        actionGroups.push({
          group: context.replace(/:/g, " ").toUpperCase(),
          items,
        });
      }
    });

    return actionGroups;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subContext, open]);

  const handleSelect = useCallback(
    (actionId: string) => {
      shortcutActionHandler(actionId, { fromCommandDialog: true })();
      onOpenChange(false);
    },
    [onOpenChange],
  );

  // Outside a facility the dialog lists only the page's actions: a page
  // without any doesn't open it.
  const nothingToShow = !facilityId && !facilityActions.length;
  useEffect(() => {
    if (open && nothingToShow) onOpenChange(false);
  }, [open, nothingToShow, onOpenChange]);

  // In a facility, the search finds patients first; the page's actions
  // follow them.
  if (facilityId) {
    return (
      <>
        {trigger}
        <PatientSearchDialog
          facilityId={facilityId}
          open={open}
          onOpenChange={onOpenChange}
          actions={facilityActions.map((group) => ({
            key: group.group,
            label: group.group,
            items: group.items.map((action) => ({
              key: action.id,
              label: action.label,
              shortcut: action.shortcut,
              onSelect: () => handleSelect(action.id),
            })),
          }))}
        />
      </>
    );
  }

  return (
    <>
      {trigger}
      <CommandDialog
        open={open && !nothingToShow}
        onOpenChange={onOpenChange}
        className="md:max-w-2xl"
      >
        {/* Marker lets shortcut handling distinguish this dialog from other cmdk pickers */}
        <div data-shortcut-command-dialog className="contents">
          <div className="border-b border-gray-100 shadow-xs">
            <CommandInput
              placeholder={t("search_page_actions")}
              className="text-base border-none focus:ring-0 sm:text-sm"
            />
          </div>
          <CommandList className="w-full md:max-h-[min(24rem,calc(75dvh-8rem))]">
            <CommandEmpty>{t("no_results")}</CommandEmpty>
            {facilityActions.map((group) => (
              <div key={group.group}>
                <CommandGroup heading={group.group} className="px-2">
                  {group.items.map((action) => (
                    <CommandItem
                      key={action.id}
                      value={action.id}
                      onSelect={() => handleSelect(action.id)}
                      className="flex justify-between rounded-md cursor-pointer hover:bg-gray-100 aria-selected:bg-gray-100"
                      autoFocus={false}
                    >
                      <span className="flex-1">{action.label}</span>
                      {action.shortcut && (
                        <CommandShortcut className="ml-2 text-xs text-gray-500 bg-white border border-gray-200 shadow-xs px-1.5 py-0.5 rounded">
                          {action.shortcut}
                        </CommandShortcut>
                      )}
                    </CommandItem>
                  ))}
                </CommandGroup>
                <CommandSeparator />
              </div>
            ))}
          </CommandList>
        </div>
      </CommandDialog>
    </>
  );
}
