import { createFileRoute, redirect } from "@tanstack/react-router";

import Login from "@/components/Auth/Login";
import { loginPageSearch } from "@/lib/router/search/auth";

export const Route = createFileRoute("/_public/login")({
  validateSearch: loginPageSearch,
  beforeLoad: ({ context, search }) => {
    if (context.auth.status !== "patient" || search.mode === "staff") return;
    if (search.redirect) {
      const url = new URL(search.redirect, window.location.origin);
      throw redirect({
        href: `${url.pathname}${url.search}${url.hash}`,
        replace: true,
      });
    }
    throw redirect({ to: "/patient/home", replace: true });
  },
  component: () => <Login />,
});
