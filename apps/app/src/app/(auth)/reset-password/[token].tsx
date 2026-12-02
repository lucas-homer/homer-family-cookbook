import { useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams, useNavigation } from "expo-router";
import * as React from "react";
import { Platform, ScrollView, View } from "react-native";
import { Loading } from "@/components/screen";
import { Button, SheetSurface, Text, TextField } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";

// Choose a new password from the emailed reset link. Using it signs you out
// everywhere else and signs you in here.
export default function ResetPassword() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const { adopt, user } = useAuth();
  const navigation = useNavigation();
  const check = useQuery({ queryKey: ["reset", token], queryFn: () => api.resetLinkOpen(token), retry: false, gcTime: 0 });
  const [password, setPassword] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  // Opened from Sign in: back to it, in the same sheet. Opened by a link while
  // signed out in the app: Sign in takes its place. Otherwise close the sheet.
  const close = () => {
    if (navigation.getState()?.index) return router.back();
    if (!user && Platform.OS !== "web") return router.replace("/sign-in");
    if (router.canGoBack()) router.back();
    else router.replace("/");
  };

  const submit = async () => {
    setBusy(true);
    setErrors({});
    try {
      const res = await api.resetPassword(token, password);
      await adopt({ token: res.token, user: res.user });
      router.replace("/");
    } catch (e) {
      if (e instanceof ApiError && e.status === 0) setErrors({ form: "You're offline. Check your connection and try again." });
      else if (e instanceof ApiError && Object.keys(e.fieldErrors).length) setErrors(e.fieldErrors);
      else setErrors({ form: "Couldn't change your password. Try again." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <SheetSurface title="New password" cancel={{ label: "Cancel", onPress: close }} fill>
      <View className="flex-1">
        <ScrollView contentContainerClassName="gap-3 px-4 pt-2 pb-8" keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets keyboardDismissMode="interactive">
          {check.isPending ? (
            <Loading />
          ) : !check.data?.open ? (
            <>
              <Text variant="headline">This reset link is not valid or has expired.</Text>
              <Text variant="callout" className="text-muted-foreground">
                Ask for a new one from Sign in, with Forgot password.
              </Text>
              <Button label="Sign in" variant="secondary" onPress={() => router.replace("/sign-in")} />
            </>
          ) : (
            <>
              <Text variant="callout" className="text-muted-foreground">
                Choose a new password. You&apos;ll be signed out on your other devices.
              </Text>
              <TextField
                label="New password"
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                autoComplete="new-password"
                textContentType="newPassword"
                autoFocus
                error={errors.password ?? errors.token}
                onSubmitEditing={submit}
              />
              {errors.form ? (
                <Text variant="footnote" className="text-destructive">
                  {errors.form}
                </Text>
              ) : null}
              <Button label="Save password" block loading={busy} disabled={!password} onPress={submit} />
            </>
          )}
        </ScrollView>
      </View>
    </SheetSurface>
  );
}
