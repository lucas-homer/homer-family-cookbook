import { Redirect, router, type Href } from "expo-router";
import * as React from "react";
import { Platform, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon, TextAction, Text, type IconName } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";

// Add a recipe: the sheet the + opens. Two ways for a recipe you have written
// down (we read it and fill in the form) and two for one you know by heart
// (you say or type it). Every row ends in the New recipe form, where nothing
// is saved until the cook taps Save.

export default function AddRecipeScreen() {
  const { user, ready } = useAuth();
  const insets = useSafeAreaInsets();
  if (!ready) return null;
  if (!user) return <Redirect href="/sign-in" />;
  // replace, not push: Cancel on the next screen goes back to where + was tapped.
  const go = (href: Href) => router.replace(href);
  return (
    <ScrollView className="bg-grouped" contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 16) + 8 }} bounces={false}>
      <View className={cn("min-h-[44px] flex-row items-center justify-between px-4", Platform.OS === "ios" ? "pt-4" : "pt-2")}>
        <TextAction label="Cancel" tone="foreground" onPress={() => router.back()} />
        <Text variant="headline">Add a recipe</Text>
        <View className="w-[60px]" />
      </View>
      <View className="gap-2.5 px-4 pt-2">
        <Section>You have it written down</Section>
        <Row icon="camera" tone="primary" title="From a photo" isNew detail="A recipe card, cookbook page or screenshot. Several pages are fine." onPress={() => go("/import-photos")} />
        <Row icon="link" tone="dark" title="From a link" isNew detail="Any recipe website" onPress={() => go("/import-link")} />
        <Note>We read it and fill in the form. You check it before saving.</Note>
        <Section>You know it by heart</Section>
        <Note>{"You say or type it. Nothing is added that you didn’t say."}</Note>
        <Row icon="mic" tone="butter" title="Dictate" detail="Say the recipe and it's typed into the form for you" onPress={() => go("/new-recipe?dictate=1")} />
        <Row icon="keyboard" tone="plain" title="Type it" detail="Start with a blank form" onPress={() => go("/new-recipe")} />
      </View>
    </ScrollView>
  );
}

function Section({ children }: { children: string }) {
  return (
    <Text variant="section" className="mx-1.5 mt-1.5">
      {children}
    </Text>
  );
}

function Note({ children }: { children: string }) {
  return (
    <Text variant="footnote" className="mx-1.5 mb-0.5">
      {children}
    </Text>
  );
}

const tiles = {
  primary: { bg: "bg-primary", icon: "primaryForeground" },
  dark: { bg: "bg-foreground", icon: "background" },
  butter: { bg: "bg-accent", icon: "accentForeground" },
  plain: { bg: "bg-muted", icon: "foreground" },
} as const;

function Row({ icon, tone, title, detail, isNew, onPress }: { icon: IconName; tone: keyof typeof tiles; title: string; detail: string; isNew?: boolean; onPress: () => void }) {
  const tile = tiles[tone];
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityHint={detail} onPress={onPress} className="flex-row items-center gap-3.5 rounded-card bg-card p-3.5 active:opacity-80">
      <View className={cn("h-12 w-12 items-center justify-center rounded-[15px]", tile.bg)}>
        <Icon name={icon} size={22} color={tile.icon} />
      </View>
      <View className="flex-1 gap-0.5">
        <View className="flex-row items-center gap-1.5">
          <Text variant="headline">{title}</Text>
          {isNew ? (
            <View className="rounded-full bg-accent px-[7px] py-[2px]">
              <Text className="text-[11px] font-bold leading-[14px] text-accent-foreground">New</Text>
            </View>
          ) : null}
        </View>
        <Text variant="footnote">{detail}</Text>
      </View>
      <Icon name="chevron" size={16} strokeWidth={2.4} color="chevron" />
    </Pressable>
  );
}
