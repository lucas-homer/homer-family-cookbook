import { router, useNavigationContainerRef, useRootNavigationState, useSegments } from "expo-router";
import { CommonActions } from "expo-router/react-navigation";
import * as React from "react";
import { useAuth } from "@/lib/auth";

/** Screens you can open in the app without being signed in. */
const OPEN = new Set(["sign-in", "join", "reset-password"]);
/** Opened from a link (invite or password reset); they take Sign in's place. */
const FROM_LINK = new Set(["join", "reset-password"]);

/**
 * Native apps use the system tab bar; the web shell is in web-shell.web.tsx.
 * The iPhone and iPad app is for signed-in family members only (the website
 * stays open to read), so signed out it always shows Sign in.
 */
export function WebShell({ children }: { children: React.ReactNode }) {
  const { user, ready } = useAuth();
  const segments = useSegments() as string[];
  const nav = useRootNavigationState();
  const container = useNavigationContainerRef();
  const first = segments[0] ?? "";

  React.useEffect(() => {
    if (!nav?.key || !ready || user || OPEN.has(first)) return;
    router.push("/sign-in");
  }, [nav?.key, ready, user, first]);

  // An invite or reset link opened while Sign in is showing would stack a
  // second sheet on top of it. iOS then draws that sheet under the status bar,
  // out of reach of Cancel. Drop Sign in from under it so only one sheet shows.
  React.useEffect(() => {
    if (!nav?.key || !FROM_LINK.has(first)) return;
    const state = container.getRootState();
    if (!state) return;
    const top = state.routes.length - 1;
    const below = state.routes.findIndex((r, i) => i < top && r.name === "sign-in");
    if (below === -1) return;
    const routes = state.routes.filter((_, i) => i !== below);
    container.dispatch(CommonActions.reset({ ...state, routes, index: routes.length - 1 } as never));
  }, [nav?.key, first, container]);

  return <>{children}</>;
}
