import { router, useGlobalSearchParams, useRootNavigationState, useSegments } from "expo-router";
import * as React from "react";
import { useAuth } from "@/lib/auth";

/**
 * Native apps use the system tab bar; the web shell is in web-shell.web.tsx.
 * The iPhone and iPad app is for signed-in family members only (the website
 * stays open to read), so signed out it always shows Sign in. Sign in, Join
 * and New password live in the (auth) group, one sheet you can use signed out.
 */
export function WebShell({ children }: { children: React.ReactNode }) {
  const { user, ready } = useAuth();
  const segments = useSegments() as string[];
  const nav = useRootNavigationState();
  const first = segments[0] ?? "";
  // A shared recipe link: Sign in names the recipe, and signing in lands on it.
  const { id } = useGlobalSearchParams<{ id?: string }>();
  const recipe = first === "recipe" && typeof id === "string" ? id : null;
  React.useEffect(() => {
    if (!nav?.key || !ready || user || first === "(auth)") return;
    router.push(recipe ? { pathname: "/sign-in", params: { recipe } } : "/sign-in");
  }, [nav?.key, ready, user, first, recipe]);
  return <>{children}</>;
}
