import { Redirect, router, useLocalSearchParams } from "expo-router";
import * as React from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRecipe } from "@/components/recipe-detail";
import { Button, Group, Icon, Text, TextAction, TextField } from "@/components/ui";
import { api, ApiError, REPORT_REASONS, type ReportReason } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useHidePerson } from "@/lib/moderation";
import { cn } from "@/lib/utils";

// Report a recipe to the family admins (App Store guideline 1.2). They get an
// email and act on it in Admin › Reports. The person who added it isn't told
// who reported it. Opened from the recipe's More menu.
export default function ReportRecipe() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user, token, ready } = useAuth();
  const insets = useSafeAreaInsets();
  const { q } = useRecipe(id);
  const { hide } = useHidePerson();
  const [reason, setReason] = React.useState<ReportReason | null>(null);
  const [details, setDetails] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [sent, setSent] = React.useState(false);

  if (!ready) return null;
  if (!user) return <Redirect href="/sign-in" />;
  const recipe = q.data?.recipe;
  const authorId = q.data?.viewer.authorId ?? null;
  const first = recipe?.firstName ?? "They";
  const close = () => (router.canGoBack() ? router.back() : router.replace(`/recipe/${id}`));

  const send = async () => {
    if (!reason || !token) return;
    setBusy(true);
    setError(null);
    try {
      await api.reportRecipe(token, id, { reason, details: details.trim() });
      setSent(true);
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 0
          ? "You're offline. Check your connection and try again."
          : e instanceof ApiError && Object.keys(e.fieldErrors).length
            ? Object.values(e.fieldErrors)[0]!
            : "Couldn't send it. Try again in a moment.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} className="flex-1 bg-grouped">
      <ScrollView contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 16) + 8 }} keyboardShouldPersistTaps="handled" bounces={false}>
        <View className={cn("min-h-[44px] flex-row items-center justify-between px-4", Platform.OS === "ios" ? "pt-4" : "pt-2")}>
          {sent ? <View className="w-[60px]" /> : <TextAction label="Cancel" tone="foreground" onPress={close} />}
          <Text variant="headline">{sent ? "Report sent" : "Report recipe"}</Text>
          <View className="w-[60px]" />
        </View>
        {sent ? (
          <View className="items-center gap-3 px-6 pt-6">
            <View className="h-16 w-16 items-center justify-center rounded-full bg-success">
              <Icon name="check" size={30} strokeWidth={2.6} color="#ffffff" />
            </View>
            <Text variant="title2" className="text-center">
              Thanks for telling us
            </Text>
            <Text variant="callout" className="text-center text-muted-foreground">
              {`The family admins got your report and will take a look, usually within a day.${authorId ? ` You can also hide ${first}'s recipes so you don't see them.` : ""}`}
            </Text>
            <Button label="Done" block className="mt-3" onPress={close} />
            {authorId && !q.data?.viewer.isAuthorHidden ? (
              <Button label={`Hide ${first}'s recipes`} variant="text" block onPress={() => hide({ id: authorId, firstName: first }, close)} />
            ) : null}
          </View>
        ) : (
          <View className="gap-3 px-4 pt-2">
            <Text variant="callout" className="text-muted-foreground">
              {`Tell the family admins what's wrong with ${recipe?.title ?? "this recipe"}. They'll see your name. ${first} won't be told who reported it.`}
            </Text>
            <Group title="What's wrong">
              {REPORT_REASONS.map((r) => (
                <Pressable
                  key={r.value}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: reason === r.value }}
                  onPress={() => setReason(r.value)}
                  className="min-h-[50px] flex-row items-center gap-3 px-4 active:bg-border/5"
                >
                  <Text className="flex-1">{r.label}</Text>
                  {reason === r.value ? <Icon name="check" size={20} strokeWidth={2.4} color="primary" /> : null}
                </Pressable>
              ))}
            </Group>
            <TextField label="Anything else? (optional)" value={details} onChangeText={setDetails} multiline maxLength={1000} />
            {error ? (
              <Text variant="footnote" className="text-destructive">
                {error}
              </Text>
            ) : null}
            <Button label="Send to the family admins" block loading={busy} disabled={!reason} onPress={send} />
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
