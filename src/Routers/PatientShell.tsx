import { cn } from "@/lib/utils";

import { SidebarInset } from "@/components/ui/sidebar";
import { AppSidebar, SidebarFor } from "@/components/ui/sidebar/app-sidebar";
import { AppSidebarProvider } from "@/components/ui/sidebar/app-sidebar-provider";
import { WorkspaceHeader } from "@/components/ui/sidebar/workspace-header";

import ErrorBoundary from "@/components/Common/ErrorBoundary";
import BrowserWarning from "@/components/ErrorPages/BrowserWarning";
import ErrorPage from "@/components/ErrorPages/DefaultErrorPage";

import {
  PatientBottomNav,
  usePatientTabsVisible,
} from "@/pages/Patient/components/PatientBottomNav";
import { PatientPhoneHeader } from "@/pages/Patient/components/PatientPhoneHeader";

import { useRefreshStickyAfterScrollLock } from "@/hooks/useRefreshStickyAfterScrollLock";
import useSidebarState from "@/hooks/useSidebarState";

import { useLayoutFlags } from "@/lib/router/layoutFlags";
import PatientUserProvider from "@/Providers/PatientUserProvider";

function PatientPage({ children }: { children: React.ReactNode }) {
  const showTabs = usePatientTabsVisible();
  return (
    <>
      <div
        className={cn(
          "min-w-0 px-4 pb-4",
          showTabs && "pb-[calc(5rem+env(safe-area-inset-bottom))] md:pb-4",
        )}
        data-cui-page
      >
        <ErrorBoundary fallback={<ErrorPage forError="PAGE_LOAD_ERROR" />}>
          {children}
        </ErrorBoundary>
      </div>
      <PatientBottomNav />
    </>
  );
}

/**
 * Chrome for the patient portal (OTP sign-in). Routes that set
 * `staticData.patientChrome: false` (the appointment booking flow) render
 * without chrome. All patient pages get the patient user context.
 */
export function PatientShell({ children }: { children: React.ReactNode }) {
  useRefreshStickyAfterScrollLock();
  const sidebarOpen = useSidebarState();
  const { patientChrome: showChrome } = useLayoutFlags();

  return (
    <PatientUserProvider>
      {showChrome ? (
        <AppSidebarProvider defaultOpen={sidebarOpen}>
          <AppSidebar sidebarFor={SidebarFor.PATIENT} />
          <SidebarInset
            id="pages"
            className="isolate min-h-dvh min-w-0 overflow-visible focus:outline-hidden md:min-h-[calc(100svh-1rem)]"
          >
            <div
              aria-hidden="true"
              className="pointer-events-none sticky top-0 -z-10 h-0 md:top-2"
            >
              <img
                src="/images/care_patient_login.svg"
                alt=""
                className="absolute inset-x-0 top-0 h-96 w-full mask-b-from-50% object-cover object-top blur-[2px] select-none md:rounded-t-xl dark:hidden"
              />
            </div>
            <BrowserWarning />
            <PatientPhoneHeader />
            <div className="hidden rounded-t-[inherit] md:contents">
              <WorkspaceHeader patient />
            </div>
            <PatientPage>{children}</PatientPage>
          </SidebarInset>
        </AppSidebarProvider>
      ) : (
        children
      )}
    </PatientUserProvider>
  );
}
