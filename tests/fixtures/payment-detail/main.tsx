import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import {
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
  useParams,
} from "@tanstack/react-router";
import i18next from "i18next";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
// The app's Toaster reads the appearance settings; the toast itself is what
// matters here.
import { Toaster } from "sonner";

// The spec builds this fixture against the page under test (the current
// page, or a saved copy of an earlier one).
import PaymentReconciliationShow from "payment-detail-page";

import { HrefLink } from "@/lib/router/HrefLink";
import { useQueryParams } from "@/lib/router/queryParams";
import { setRouter } from "@/lib/router/routerRef";
import { paymentListSearch } from "@/lib/router/search/billing";
import { paymentListQuery } from "@/pages/Facility/billing/paymentReconciliation/paymentListQuery";
import { useNavigationTrail } from "@/Utils/navigationTrail";

import { ShortcutProvider } from "@/context/ShortcutContext";

import "@/style/index.css";
import en from "../../../public/locale/en.json";

await i18next.init({
  lng: "en-IN",
  fallbackLng: "en",
  resources: { en: { translation: en } },
});

/** The app shell's content column: a 16rem sidebar beside it from md up. */
function Shell() {
  // As the app shell: previous / next finds the list it came from here.
  useNavigationTrail();
  return (
    <div className="flex min-h-dvh">
      <div className="hidden w-64 shrink-0 md:block" aria-hidden="true" />
      <div className="flex min-w-0 flex-1 flex-col gap-4 px-4 pb-4 md:px-6">
        <div className="h-14 shrink-0" aria-hidden="true" />
        <Outlet />
      </div>
    </div>
  );
}

function PaymentPage() {
  const { facilityId, paymentReconciliationId } = useParams({
    strict: false,
  }) as { facilityId: string; paymentReconciliationId: string };
  return (
    <PaymentReconciliationShow
      facilityId={facilityId}
      paymentReconciliationId={paymentReconciliationId}
    />
  );
}

/**
 * The payments page, reduced to its query and a link per payment: the
 * detail page's previous / next reads the same cached page.
 */
function PaymentListPage() {
  const { facilityId } = useParams({ strict: false }) as {
    facilityId: string;
  };
  const [search] = useQueryParams(paymentListSearch);
  const { data } = useQuery(paymentListQuery(facilityId, undefined, search));
  return (
    <>
      <h1>/facility/$facilityId/billing/payments</h1>
      <ul>
        {data?.results.map((payment) => (
          <li key={payment.id}>
            <HrefLink
              href={`/facility/${facilityId}/billing/payments/${payment.id}`}
            >
              {payment.id}
            </HrefLink>
          </li>
        ))}
      </ul>
    </>
  );
}

const rootRoute = createRootRoute({ component: Shell });

/** A page the detail page links to: its heading names the path. */
const stub = (path: string) =>
  createRoute({
    getParentRoute: () => rootRoute,
    path,
    component: () => <h1>{path}</h1>,
  });

const router = createRouter({
  routeTree: rootRoute.addChildren([
    createRoute({
      getParentRoute: () => rootRoute,
      path: "/facility/$facilityId/billing/payments/$paymentReconciliationId",
      component: PaymentPage,
    }),
    createRoute({
      getParentRoute: () => rootRoute,
      path: "/facility/$facilityId/billing/payments",
      component: PaymentListPage,
    }),
    stub(
      "/facility/$facilityId/billing/payments/$paymentReconciliationId/print",
    ),
    stub("/facility/$facilityId/billing/invoices/$invoiceId"),
    stub("/facility/$facilityId/billing/invoice/$invoiceId/print"),
    stub("/facility/$facilityId/billing/account/$accountId"),
  ]),
});
setRouter(router);

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false } },
});

createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={queryClient}>
    <I18nextProvider i18n={i18next}>
      <ShortcutProvider>
        <RouterProvider router={router} />
        <Toaster />
      </ShortcutProvider>
    </I18nextProvider>
  </QueryClientProvider>,
);
