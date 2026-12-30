import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import i18next from "i18next";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";

import DispenseDrawer from "@/components/Consumable/DispenseDrawer";

import { setRouter } from "@/lib/router/routerRef";

import { ShortcutProvider } from "@/context/ShortcutContext";
import { LocationRead } from "@/types/location/location";

import "@/style/index.css";
import en from "../../../public/locale/en.json";

await i18next.init({
  lng: "en-IN",
  fallbackLng: "en",
  resources: { en: { translation: en } },
});

const location = {
  id: "loc1",
  name: "Main Pharmacy",
  inventory_usage: "stock",
} as unknown as LocationRead;

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
});

/** The dispense drawer, open at a known location; the test serves its API. */
function Fixture() {
  return (
    <ShortcutProvider>
      <DispenseDrawer
        open
        onOpenChange={() => {}}
        patientId="p1"
        encounterId="e1"
        initialLocation={location}
      />
    </ShortcutProvider>
  );
}

// The drawer reads its facility from the URL, and its summary links on.
const router = createRouter({
  routeTree: createRootRoute({ component: Fixture }),
  history: createMemoryHistory({ initialEntries: ["/facility/f1/pharmacy"] }),
});
setRouter(router);

createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={queryClient}>
    <I18nextProvider i18n={i18next}>
      <RouterProvider router={router} />
    </I18nextProvider>
  </QueryClientProvider>,
);
