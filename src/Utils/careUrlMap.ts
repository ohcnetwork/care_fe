// Used by care.config.ts to pick the backend and by scripts/validate-env.ts to
// check the setting, so keep it free of imports.

// window.location.origin has no trailing slash, default port or capital letters,
// but a REACT_CARE_URL_MAP key may be written with them. A key with anything
// after the origin, such as a path, doesn't stand for it.
export const toOrigin = (key: string) => {
  try {
    const url = new URL(key);
    return url.href === `${url.origin}/` ? url.origin : undefined;
  } catch {
    return undefined;
  }
};

/** The different backends that keys for `origin` map to. */
export const backendsFor = (map: Record<string, string>, origin: string) =>
  new Set(
    Object.entries(map)
      .filter(([key]) => toOrigin(key) === origin)
      .map(([, url]) => url),
  );
