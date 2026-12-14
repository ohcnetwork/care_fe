import BrowserWarning from "@/components/ErrorPages/BrowserWarning";

/**
 * Chrome of the public area (sign-in and pages for patients). Exported under
 * this name so Care Apps can override it through
 * `REACT_MFE_REGISTERED_COMPONENTS=PublicRouter`. It does no routing: the
 * current page arrives as `children`, which an override must render.
 */
export function PublicRouter({ children }: { children: React.ReactNode }) {
  return (
    <>
      <BrowserWarning />
      {children}
    </>
  );
}
