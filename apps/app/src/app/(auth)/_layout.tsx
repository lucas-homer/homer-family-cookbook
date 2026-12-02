import { Stack } from "expo-router";
import { useTheme } from "@/theme/use-theme";

/**
 * Sign in, Join and New password share one sheet. An invite or reset link
 * opened while Sign in is showing slides Join or New password in inside that
 * same sheet, rather than stacking a second sheet on top (iOS drew that one
 * under the status bar, out of reach of Cancel). Cancel goes back to Sign in.
 */
export default function AuthLayout() {
  const { colors } = useTheme();
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.grouped } }} />;
}
