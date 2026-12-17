import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

import actionsJson from "@/config/keyboardShortcuts.json";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  ShortcutHandlers,
  useKeyboardShortcuts,
} from "@/hooks/useKeyboardShortcuts";
import { FacilityAction } from "@/types/shortcuts";
import {
  formatKeyboardShortcut,
  shortcutActionHandler,
} from "@/Utils/keyboardShortcutUtils";
import { expandShortcutContext } from "@/Utils/shortcutUtils";

interface ShortcutContextType {
  /**
   * Whether the command dialog is open
   */
  commandDialogOpen: boolean;
  /**
   * Set the command dialog open state
   */
  setCommandDialogOpen: (open: boolean) => void;
  /**
   * Current shortcut sub-context (e.g., "appointment-detail", "patient-detail")
   */
  subContext?: string;
  /**
   * Set the current shortcut sub-context
   */
  setSubContext: (subContext?: string) => void;
  /**
   * Whether shortcuts should run even when input fields are focused
   */
  ignoreInputFields: boolean;
  /**
   * Set whether shortcuts should run even when input fields are focused
   */
  setIgnoreInputFields: (ignore: boolean) => void;
  /**
   * Get the display string for a shortcut action ID based on current context
   */
  getShortcutDisplay: (actionId: string) => string | undefined;
  /**
   * Push a sub-context override (used by `useShortcutSubContext`). The latest
   * pushed one applies; returns a function that removes it again.
   */
  pushSubContext: (subContext: string) => () => void;
  /** Like `pushSubContext`, for `ignoreInputFields`. */
  pushIgnoreInputFields: (ignore: boolean) => () => void;
}

/**
 * A stack of overrides: the latest pushed value applies, and removing it
 * restores the one below (e.g. a sheet's context over its page's).
 */
function useOverrideStack<T>() {
  const [stack, setStack] = useState<{ value: T }[]>([]);
  const push = useCallback((value: T) => {
    const entry = { value };
    setStack((previous) => [...previous, entry]);
    return () => setStack((previous) => previous.filter((e) => e !== entry));
  }, []);
  return [stack.at(-1), push] as const;
}

const ShortcutContext = createContext<ShortcutContextType | null>(null);

interface ShortcutProviderProps {
  children: React.ReactNode;
  /**
   * Whether shortcuts should run even when input fields are focused
   * @default false
   */
  ignoreInputFields?: boolean;
}

export function ShortcutProvider({
  children,
  ignoreInputFields: defaultIgnoreInputFields = false,
}: ShortcutProviderProps) {
  const [commandDialogOpen, setCommandDialogOpen] = useState(false);
  const [baseSubContext, setSubContext] = useState<string | undefined>();
  const [baseIgnoreInputFields, setIgnoreInputFields] = useState(
    defaultIgnoreInputFields,
  );
  const [subContextOverride, pushSubContext] = useOverrideStack<string>();
  const [ignoreInputFieldsOverride, pushIgnoreInputFields] =
    useOverrideStack<boolean>();
  const subContext = subContextOverride
    ? subContextOverride.value
    : baseSubContext;
  const ignoreInputFields = ignoreInputFieldsOverride
    ? ignoreInputFieldsOverride.value
    : baseIgnoreInputFields;
  const isMobile = useIsMobile();

  // Facility shortcuts logic (moved from useShortcutSubContext)
  const actions = useMemo((): FacilityAction[] => {
    const allContexts = expandShortcutContext(subContext || "");

    return [
      ...(subContext?.includes("-global") ? [] : ["global"]),
      ...allContexts,
    ]
      .map((context) => {
        const contextActions = actionsJson[context as keyof typeof actionsJson];

        if (!contextActions) return [];
        return contextActions.map((a) => ({
          id: a.action,
          handler: shortcutActionHandler(a.action),
        }));
      })
      .flat();
  }, [subContext]);

  const handlers = useMemo(() => {
    const handlersMap: ShortcutHandlers = {};

    actions.forEach((action) => {
      handlersMap[action.id] = () => {
        action.handler();
      };
    });

    handlersMap["show-shortcuts"] = () => setCommandDialogOpen(true);

    return handlersMap;
  }, [actions]);

  // Function to get shortcut display string for an action ID
  const getShortcutDisplay = useMemo(() => {
    return (actionId: string): string | undefined => {
      if (isMobile) {
        return undefined;
      }

      // Search through current context hierarchy + global, unless the
      // context turns the global shortcuts off.
      const allContexts = expandShortcutContext(subContext || "");
      const contextsToSearch = [
        ...(subContext?.includes("-global") ? [] : ["global"]),
        ...allContexts,
      ];

      for (const context of contextsToSearch) {
        const contextActions = actionsJson[context as keyof typeof actionsJson];
        if (!contextActions) continue;

        const shortcut = contextActions.find((s) => s.action === actionId);
        if (shortcut) {
          return formatKeyboardShortcut(shortcut.key);
        }
      }

      return undefined;
    };
  }, [subContext, isMobile]);

  // Set up facility shortcuts
  useKeyboardShortcuts(
    ["global", ...expandShortcutContext(subContext || "")],
    handlers,
    subContext,
    ignoreInputFields,
  );

  const value = useMemo(
    () => ({
      commandDialogOpen,
      setCommandDialogOpen,
      subContext,
      setSubContext,
      ignoreInputFields,
      setIgnoreInputFields,
      getShortcutDisplay,
      pushSubContext,
      pushIgnoreInputFields,
    }),
    [
      commandDialogOpen,
      subContext,
      ignoreInputFields,
      getShortcutDisplay,
      pushSubContext,
      pushIgnoreInputFields,
    ],
  );

  return (
    <ShortcutContext.Provider value={value}>
      {children}
    </ShortcutContext.Provider>
  );
}

export function useShortcuts() {
  const context = useContext(ShortcutContext);
  if (!context) {
    throw new Error("useShortcuts must be used within a ShortcutProvider");
  }
  return context;
}

/**
 * Hook to get shortcut display strings based on current context.
 * Returns a function that can be called with an action ID to get the display string.
 *
 * This hook automatically uses the current shortcut context hierarchy, so shortcuts
 * from parent contexts (e.g., "facility" when in "facility:patient:home") are available.
 * It also supports multiple context hierarchies with the & separator.
 *
 * @returns Function to get display string for an action ID
 *
 * @example
 * // In a component with context "facility:patient:home"
 * const getShortcutDisplay = useShortcutDisplay();
 * const printShortcut = getShortcutDisplay("print-button"); // "P" (from global or facility context)
 * const tokenShortcut = getShortcutDisplay("print-token"); // "P" (from facility:patient:home context)
 *
 * @example
 * // Usage in a button component
 * function PrintButton() {
 *   const getShortcutDisplay = useShortcutDisplay();
 *   const shortcut = getShortcutDisplay("print-button");
 *
 *   return (
 *     <button data-shortcut-id="print-button">
 *       Print {shortcut && <span className="ml-2 text-xs">({shortcut})</span>}
 *     </button>
 *   );
 * }
 */
export function useShortcutDisplay() {
  const { getShortcutDisplay } = useShortcuts();
  return getShortcutDisplay;
}

/**
 * Hook to set a shortcut sub-context for the current component.
 * This is a one-liner alternative to manually managing sub-contexts.
 *
 * @param subContext - The sub-context to set (e.g., "facility:appointment:detail")
 * @param options - Optional configuration
 * @param options.ignoreInputFields - Whether shortcuts should run even when input fields are focused
 *
 * @example
 * // Basic usage with just sub-context
 * useShortcutSubContext("patient:search:-global");
 *
 * @example
 * // With ignoreInputFields for dialogs/modals
 * const [open, setOpen] = useState(false);
 * useShortcutSubContext(
 *   open ? "patient:search:-global" : undefined,
 *   { ignoreInputFields: open }
 * );
 *
 * @example
 * // Always ignore input fields (e.g., for search pages)
 * useShortcutSubContext("patient:search:-global", { ignoreInputFields: true });
 */
export function useShortcutSubContext(
  subContext?: string,
  options?: {
    ignoreInputFields?: boolean;
  },
) {
  const shortcuts = useShortcuts();
  const { pushSubContext, pushIgnoreInputFields } = shortcuts;

  // Depend on the stable push functions only: depending on the context value
  // would re-run these effects in every user on any shortcut state change.
  useEffect(() => {
    if (subContext) return pushSubContext(subContext);
  }, [subContext, pushSubContext]);

  const ignoreInputFields = options?.ignoreInputFields;
  useEffect(() => {
    if (ignoreInputFields !== undefined)
      return pushIgnoreInputFields(ignoreInputFields);
  }, [ignoreInputFields, pushIgnoreInputFields]);

  return shortcuts;
}
