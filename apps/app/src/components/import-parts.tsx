import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import * as React from "react";
import { ActivityIndicator, View } from "react-native";
import { Button, Icon, Text, TextAction, type IconName } from "@/components/ui";
import { api, toTag } from "@/lib/api";
import { draftFromImport, importBanner, setPendingImport, type ImportedRecipe } from "@/lib/recipe-import";
import type * as ImagePicker from "expo-image-picker";
import { useTheme } from "@/theme/use-theme";

// Pieces shared by the two import screens (photos and link): the header, the
// "Reading your recipe…" wait, the problem card, and handing the result to
// the New recipe form.

export function ImportHeader({ title, onCancel }: { title: string; onCancel: () => void }) {
  return (
    <View className="min-h-[44px] flex-row items-center justify-between px-4 pb-3">
      <TextAction label="Cancel" tone="foreground" onPress={onCancel} />
      <Text variant="headline">{title}</Text>
      <View className="w-[60px]" />
    </View>
  );
}

export function Reading({ children }: { children?: React.ReactNode }) {
  const { colors } = useTheme();
  return (
    <View className="flex-1 items-center justify-center gap-5 px-8" accessibilityLiveRegion="polite">
      {children}
      <ActivityIndicator size="large" color={colors.primary} />
      <View className="items-center gap-1.5">
        <Text variant="title2" className="text-center">
          Reading your recipe…
        </Text>
        <Text variant="subhead" className="text-center text-muted-foreground">
          Usually 10 to 20 seconds. Keep the app open.
        </Text>
      </View>
    </View>
  );
}

export type ProblemAction = { label: string; icon?: IconName; onPress: () => void };

export function Problem({ title, detail, actions }: { title: string; detail: string; actions: ProblemAction[] }) {
  return (
    <View className="gap-5 px-4 pt-6" accessibilityLiveRegion="polite">
      <View className="items-center gap-3 rounded-card bg-card px-5 py-6">
        <View className="h-12 w-12 items-center justify-center rounded-full bg-primary/10">
          <Icon name="note" size={22} color="primary" />
        </View>
        <Text variant="title3" className="text-center">
          {title}
        </Text>
        <Text variant="subhead" className="text-center text-muted-foreground">
          {detail}
        </Text>
      </View>
      <View className="gap-3">
        {actions.map((a, i) => (
          <Button key={a.label} label={a.label} icon={a.icon} block variant={i === 0 ? "primary" : "secondary"} size={i === 0 ? "lg" : "md"} onPress={a.onPress} />
        ))}
      </View>
    </View>
  );
}

/** Fills in the New recipe form from what the server read, and opens it in place of the import screen. */
export function useOpenImported() {
  const client = useQueryClient();
  return React.useCallback(
    async (recipe: ImportedRecipe, opts: { pages?: number; photos?: ImagePicker.ImagePickerAsset[] } = {}) => {
      // The tags are usually cached already; they turn the read tag names into the form's picks.
      const tags = await client
        .fetchQuery({ queryKey: ["tags"], queryFn: api.tags, staleTime: 5 * 60_000 })
        .then((r) => r.tags.map(toTag))
        .catch(() => []);
      setPendingImport({ draft: draftFromImport(recipe, tags), banner: importBanner(recipe, opts.pages), photos: opts.photos ?? [] });
      router.replace("/new-recipe?from=import");
    },
    [client],
  );
}
