// scripts/validate-env.ts loads this module in Node, so it must not use `@/`
// imports or enums.
import { z } from "zod";

export const NAV_SCOPES = [
  "facility",
  "organization",
  "location",
  "service",
  "admin",
  "patient",
  "all",
] as const;

export type NavScope = (typeof NAV_SCOPES)[number];

export const isExternalUrl = (url: string) => {
  try {
    const { protocol } = new URL(url);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
};

// "//host" is protocol-relative: it starts with a slash but leaves the app.
const isAppPath = (url: string) => url.startsWith("/") && !url.startsWith("//");

export const customNavLinkSchema = z.object({
  name: z.string().min(1),
  url: z.string().refine((url) => isAppPath(url) || isExternalUrl(url), {
    message:
      "Must be an app path starting with / (not //) or an absolute http(s) URL",
  }),
  openInNewTab: z.boolean().optional(),
  placement: z.array(z.enum(NAV_SCOPES)).default(["all"]),
});

export const customNavLinksSchema = z.array(customNavLinkSchema);

export type CustomNavLink = z.input<typeof customNavLinkSchema>;
