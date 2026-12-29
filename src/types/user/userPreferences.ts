export interface QuickLinkCustom {
  link: string;
  title: string;
  icon?: string;
  description?: string;
  facilityId: string;
}

export interface QuickLinksPreferences {
  blacklist?: string[];
  custom_links?: QuickLinkCustom[];
}

export interface EncounterListPreferences {
  /** An encounter class, or "all"; see useDefaultEncounterClass. */
  default_class?: string;
}

export interface UserPreferenceRequest {
  preference: string;
  version?: string;
  value: Record<string, unknown>;
}

export interface UncodedEntriesPreferences {
  /** Offer to save a symptom or diagnosis as typed; off until turned on. */
  enabled?: boolean;
}
