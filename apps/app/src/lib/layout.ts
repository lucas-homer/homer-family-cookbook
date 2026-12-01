import { Platform, useWindowDimensions } from "react-native";

/** On the web, windows this wide get the sidebar instead of the bottom tab bar. */
export const SIDEBAR_MIN_WIDTH = 1024;
export const SIDEBAR_WIDTH = 248;

/** Web only: true when the sidebar is showing (desktop and wide tablets in a browser). */
export function useHasSidebar() {
  const { width } = useWindowDimensions();
  return Platform.OS === "web" && width >= SIDEBAR_MIN_WIDTH;
}

/** Web only: true when the bottom tab bar is showing (phones in a browser). */
export function useHasWebTabBar() {
  const { width } = useWindowDimensions();
  return Platform.OS === "web" && width < SIDEBAR_MIN_WIDTH;
}

/** Routes that take the whole window on the web, with no sidebar or tab bar. */
export const FULL_WINDOW = new Set(["cook", "new-recipe", "edit-recipe"]);
