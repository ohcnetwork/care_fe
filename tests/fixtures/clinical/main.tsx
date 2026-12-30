import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import i18next from "i18next";
import { createRoot } from "react-dom/client";
import { initReactI18next } from "react-i18next";
import { Toaster } from "sonner";

import { setRouter } from "@/lib/router/routerRef";

import { type AuthContextType, AuthUserContext } from "@/hooks/useAuthUser";

import "@/style/index.css";

const scenarios = {
  admin: () => import("./admin"),
  chart: () => import("./chart"),
  prescriptions: () => import("./prescriptions"),
  templates: () => import("./templates"),
};
const scenario = new URLSearchParams(location.search).get("case");
const { default: component } =
  await scenarios[scenario as keyof typeof scenarios]();

await i18next.use(initReactI18next).init({
  lng: "en",
  resources: {
    en: { translation: await (await fetch("/locale/en.json")).json() },
  },
});

const auth = {
  user: { id: "u1", username: "doctor", first_name: "Asha", last_name: "Rao" },
} as AuthContextType;
const client = new QueryClient({
  defaultOptions: { queries: { retry: false } },
});
const root = createRootRoute();
const router = createRouter({
  routeTree: root.addChildren([
    createRoute({
      getParentRoute: () => root,
      path: "/facility/$facilityId",
      component,
    }),
  ]),
  history: createMemoryHistory({ initialEntries: ["/facility/test"] }),
});
setRouter(router);

createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={client}>
    <AuthUserContext.Provider value={auth}>
      <RouterProvider router={router} />
      <Toaster />
    </AuthUserContext.Provider>
  </QueryClientProvider>,
);
