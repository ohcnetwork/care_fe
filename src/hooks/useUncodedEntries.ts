import { useContext } from "react";

import { AuthUserContext } from "@/hooks/useAuthUser";
import useUserPreferences from "@/hooks/useUserPreferences";

import { UncodedEntriesPreferences } from "@/types/user/userPreferences";
import careConfig from "@careConfig";

const PREFERENCE = "uncoded_entries";

function isEnabled(preferences: Record<string, unknown> | undefined) {
  return (
    careConfig.enableUncodedEntries &&
    (preferences?.[PREFERENCE] as UncodedEntriesPreferences | undefined)
      ?.enabled === true
  );
}

/**
 * Whether the symptom and diagnosis search offers to save a term as typed.
 * The deployment makes it available (REACT_ENABLE_UNCODED_ENTRIES); each user
 * then turns it on in their preferences.
 */
export function useUncodedEntries() {
  // Read without `useAuthUser`, which throws when no staff user is signed in:
  // the questionnaire also renders without one (the Scribe fill harness), and
  // then the search only offers listed terms.
  return isEnabled(useContext(AuthUserContext)?.user?.preferences);
}

/** The user's own setting, for their preferences page. */
export function useUncodedEntriesSetting() {
  const { preferences, setPreference, isPending } = useUserPreferences({});

  const setEnabled = (enabled: boolean) =>
    setPreference(PREFERENCE, { enabled });

  return {
    available: careConfig.enableUncodedEntries,
    enabled: isEnabled(preferences),
    setEnabled,
    isSaving: isPending,
  };
}
