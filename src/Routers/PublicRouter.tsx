import BrowserWarning from "@/components/ErrorPages/BrowserWarning";

/**
 * Chrome of the public area (sign-in and pages for patients). Exported under
 * this name so Care Apps can override it through
 * `REACT_MFE_REGISTERED_COMPONENTS=PublicRouter`.
 */
export function PublicRouter({ children }: { children: React.ReactNode }) {
  return (
    <>
      <BrowserWarning />
      {children}
    </>
  );
}
