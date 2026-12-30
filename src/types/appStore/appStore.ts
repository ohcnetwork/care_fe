export interface AppManifestFrontend {
  url: string;
  name: string;
  /** Not every published app sets this (e.g. `care-ai-vision` omits it). */
  plug?: string;
  config?: Record<string, string>;
}

export interface AppManifestBackend {
  healthCheck?: string;
}

export interface AppStoreOrganisation {
  name: string;
  description?: string;
  verified?: boolean;
  logo?: string;
}

export interface AppStoreTag {
  slug: string;
  name: string;
}

/** A published app, as returned by the App Store API (list and detail). */
export interface AppStorePlugin {
  id: string;
  name: string;
  description: string;
  publisher: string;
  license?: string;
  icon?: string;
  categories?: string[];
  frontend: AppManifestFrontend;
  backend?: AppManifestBackend;
  organisation: AppStoreOrganisation;
  tags: AppStoreTag[];
  repository: string;
  /** The branch of `repository` that the store indexes, e.g. `care-3.1`. */
  branch?: string;
  /** The CARE release the app is built for, e.g. `3.1`. */
  care_version?: string;
  /** The indexed commit of `branch`. */
  commit?: string;
  /** When the store approved the listing (ISO 8601). */
  approved_at?: string;
  /** When the store last indexed the listing (ISO 8601). */
  updated_at?: string;
  /** Only present on the single-app detail endpoint. */
  readme?: string;
}

/** Paginated response from `GET {apiUrl}?tag=&limit=&offset=`. */
export interface AppStoreListResponse {
  count: number;
  items: AppStorePlugin[];
}
