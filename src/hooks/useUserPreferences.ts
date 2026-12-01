import {
  useIsMutating,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useReducer } from "react";

import useAuthUser from "@/hooks/useAuthUser";

import mutate from "@/Utils/request/mutate";
import userApi from "@/types/user/userApi";
import {
  QuickLinkCustom,
  QuickLinksPreferences,
} from "@/types/user/userPreferences";

enum ActionType {
  ADD_CUSTOM_LINK = "ADD_CUSTOM_LINK",
  REMOVE_CUSTOM_LINK = "REMOVE_CUSTOM_LINK",
  UPDATE_CUSTOM_LINK = "UPDATE_CUSTOM_LINK",
  BLACKLIST_SHORTCUT = "BLACKLIST_SHORTCUT",
  UNBLACKLIST_SHORTCUT = "UNBLACKLIST_SHORTCUT",
  SET_BLACKLIST = "SET_BLACKLIST",
  SET_PREFERENCE = "SET_PREFERENCE",
  SET_CUSTOM_LINKS = "SET_CUSTOM_LINKS",
  RESET_PREFERENCES = "RESET_PREFERENCES",
}

// Action types for preferences reducer
type PreferencesAction =
  | { type: ActionType.ADD_CUSTOM_LINK; payload: QuickLinkCustom }
  | {
      type: ActionType.REMOVE_CUSTOM_LINK;
      payload: { link: string; facilityId?: string };
    }
  | { type: ActionType.UPDATE_CUSTOM_LINK; payload: QuickLinkCustom }
  | { type: ActionType.BLACKLIST_SHORTCUT; payload: string }
  | { type: ActionType.UNBLACKLIST_SHORTCUT; payload: string }
  | { type: ActionType.SET_BLACKLIST; payload: string[] }
  | {
      type: ActionType.SET_PREFERENCE;
      key: string;
      payload: unknown;
    }
  | { type: ActionType.SET_CUSTOM_LINKS; payload: QuickLinksPreferences }
  | { type: ActionType.RESET_PREFERENCES; payload: Record<string, unknown> };
export const MAX_QUICK_LINKS = 10;

const SET_PREFERENCES_MUTATION_KEY = ["setPreferences"];

function preferencesReducer(
  state: Record<string, unknown>,
  action: PreferencesAction,
): Record<string, unknown> {
  const facilityQuickLinks = getFacilityQuickLinks(state);
  switch (action.type) {
    case ActionType.ADD_CUSTOM_LINK: {
      return {
        ...state,
        facility_quick_links: {
          ...facilityQuickLinks,
          custom_links: [
            ...(facilityQuickLinks.custom_links ?? []),
            action.payload,
          ],
        },
      };
    }
    case ActionType.REMOVE_CUSTOM_LINK: {
      return {
        ...state,
        facility_quick_links: {
          ...facilityQuickLinks,
          // Remove only the link visible in this facility (its own or a global one).
          custom_links: facilityQuickLinks.custom_links?.filter(
            (link) =>
              link.link !== action.payload.link ||
              (!!link.facilityId &&
                link.facilityId !== action.payload.facilityId),
          ),
        },
      };
    }
    case ActionType.UPDATE_CUSTOM_LINK: {
      return {
        ...state,
        facility_quick_links: {
          ...facilityQuickLinks,
          custom_links: facilityQuickLinks.custom_links?.map((link) =>
            link.link === action.payload.link &&
            link.facilityId === action.payload.facilityId
              ? action.payload
              : link,
          ),
        },
      };
    }
    case ActionType.BLACKLIST_SHORTCUT: {
      return {
        ...state,
        facility_quick_links: {
          ...facilityQuickLinks,
          blacklist: [...(facilityQuickLinks.blacklist ?? []), action.payload],
        },
      };
    }
    case ActionType.UNBLACKLIST_SHORTCUT: {
      return {
        ...state,
        facility_quick_links: {
          ...facilityQuickLinks,
          blacklist: facilityQuickLinks.blacklist?.filter(
            (id) => id !== action.payload,
          ),
        },
      };
    }
    case ActionType.SET_BLACKLIST: {
      return {
        ...state,
        facility_quick_links: {
          ...facilityQuickLinks,
          blacklist: action.payload,
        },
      };
    }
    case ActionType.SET_PREFERENCE: {
      return {
        ...state,
        [action.key]: action.payload,
      };
    }
    case ActionType.SET_CUSTOM_LINKS: {
      return {
        ...state,
        facility_quick_links: action.payload,
      };
    }
    case ActionType.RESET_PREFERENCES: {
      return action.payload;
    }
    default:
      return state;
  }
}

function getFacilityQuickLinks(
  state: Record<string, unknown>,
): QuickLinksPreferences {
  return (
    state.facility_quick_links ?? {
      custom_links: [],
      blacklist: [],
    }
  );
}

// Links without a facilityId are admin/global links and are shown for every facility.
function getLinksForFacility(
  links: QuickLinkCustom[] | undefined,
  facilityId?: string,
): QuickLinkCustom[] {
  return (
    links?.filter(
      (link) => !link.facilityId || link.facilityId === facilityId,
    ) ?? []
  );
}

interface UserPreferencesContext {
  facilityId?: string;
}

function useUserPreferences({ facilityId }: UserPreferencesContext) {
  const user = useAuthUser();
  const queryClient = useQueryClient();

  // Reducer for local state changes
  const [preferences, dispatch] = useReducer(
    preferencesReducer,
    user.preferences ?? {},
  );
  const facilityQuickLinks = getFacilityQuickLinks(preferences);
  const blacklist = facilityQuickLinks.blacklist ?? [];
  const customLinks = useMemo(
    () => getLinksForFacility(facilityQuickLinks.custom_links, facilityId),
    [facilityQuickLinks.custom_links, facilityId],
  );

  // Mutation to sync with backend
  const { mutate: syncPreferences } = useMutation({
    mutationKey: SET_PREFERENCES_MUTATION_KEY,
    mutationFn: mutate(userApi.setPreferences, {
      pathParams: { username: user.username },
    }),
    // Stay pending until the refreshed user arrives, so callers can wait
    // for one save to land before starting the next.
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["currentUser"] }),
    // Drop the optimistic local change when the save fails.
    onError: () =>
      dispatch({
        type: ActionType.RESET_PREFERENCES,
        payload: user.preferences ?? {},
      }),
  });
  // Counted across hook instances, so a save started by a component that has
  // since unmounted (e.g. the closed mobile sidebar) still counts as pending.
  const isPending =
    useIsMutating({ mutationKey: SET_PREFERENCES_MUTATION_KEY }) > 0;

  // Sync reducer state when server state changes (after query invalidation)
  useEffect(() => {
    dispatch({
      type: ActionType.RESET_PREFERENCES,
      payload: user?.preferences ?? {},
    });
  }, [user?.preferences]);

  const getAffectedPreferenceKey = (action: PreferencesAction): string => {
    if (action.type === ActionType.SET_PREFERENCE) {
      return action.key;
    }
    return "facility_quick_links";
  };

  // Wrapped dispatch that also syncs to backend
  const updatePreferences = useCallback(
    (action: PreferencesAction) => {
      dispatch(action);
      const newState = preferencesReducer(preferences, action);
      const key = getAffectedPreferenceKey(action);

      syncPreferences({
        version: "0.0.1",
        preference: key,
        value: newState[key] as Record<string, unknown>,
      });
    },
    [preferences, syncPreferences],
  );

  const setPreference = useCallback(
    (key: string, value: Record<string, unknown>) => {
      updatePreferences({
        type: ActionType.SET_PREFERENCE,
        key,
        payload: value,
      });
    },
    [updatePreferences],
  );

  // Custom links methods
  const addCustomLink = useCallback(
    (link: QuickLinkCustom) => {
      if (customLinks.length >= MAX_QUICK_LINKS) {
        return false;
      }
      updatePreferences({ type: ActionType.ADD_CUSTOM_LINK, payload: link });
      return true;
    },
    [customLinks, updatePreferences],
  );

  const removeCustomLink = useCallback(
    (linkHref: string) => {
      updatePreferences({
        type: ActionType.REMOVE_CUSTOM_LINK,
        payload: { link: linkHref, facilityId },
      });
    },
    [updatePreferences, facilityId],
  );

  const updateCustomLink = useCallback(
    (link: QuickLinkCustom) => {
      updatePreferences({ type: ActionType.UPDATE_CUSTOM_LINK, payload: link });
    },
    [updatePreferences],
  );

  // Blacklist methods (for hiding default shortcuts)
  const blacklistShortcut = useCallback(
    (shortcutId: string) => {
      updatePreferences({
        type: ActionType.BLACKLIST_SHORTCUT,
        payload: shortcutId,
      });
    },
    [updatePreferences],
  );

  const unblacklistShortcut = useCallback(
    (shortcutId: string) => {
      updatePreferences({
        type: ActionType.UNBLACKLIST_SHORTCUT,
        payload: shortcutId,
      });
    },
    [updatePreferences],
  );

  const setBlacklist = useCallback(
    (shortcutIds: string[]) => {
      updatePreferences({
        type: ActionType.SET_BLACKLIST,
        payload: shortcutIds,
      });
    },
    [updatePreferences],
  );

  // Resets the custom links for the current facility. Other facilities' links remain unchanged.
  const resetCustomLinks = useCallback(() => {
    const filteredCustomLinks = facilityQuickLinks.custom_links?.filter(
      (link) => !!link.facilityId && link.facilityId !== facilityId,
    );
    updatePreferences({
      type: ActionType.SET_CUSTOM_LINKS,
      payload: { ...facilityQuickLinks, custom_links: filteredCustomLinks },
    });
  }, [updatePreferences, facilityQuickLinks, facilityId]);

  const canAddMoreLinks = customLinks.length < MAX_QUICK_LINKS;

  const isBlacklisted = useCallback(
    (shortcutId: string) => {
      return facilityQuickLinks.blacklist?.includes(shortcutId) ?? false;
    },
    [facilityQuickLinks.blacklist],
  );

  // A facility checks the links it shows; a global link must not clash with any facility.
  const isCustomLink = useCallback(
    (linkHref: string) =>
      (facilityId ? customLinks : (facilityQuickLinks.custom_links ?? [])).some(
        (link) => link.link === linkHref,
      ),
    [facilityId, customLinks, facilityQuickLinks.custom_links],
  );

  return {
    preferences,
    isPending,
    // Raw dispatch for advanced usage
    dispatch: updatePreferences,
    setPreference,
    // Custom links methods
    addCustomLink,
    removeCustomLink,
    updateCustomLink,
    isCustomLink,
    customLinks,
    canAddMoreLinks,
    maxCustomLinks: MAX_QUICK_LINKS,
    // Blacklist methods
    blacklistShortcut,
    unblacklistShortcut,
    setBlacklist,
    isBlacklisted,
    blacklist,
    resetCustomLinks,
  };
}

export default useUserPreferences;
