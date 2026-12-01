import { router } from "expo-router";
import * as React from "react";
import { Platform, ScrollView, Share, View } from "react-native";
import { Empty, useTopInset } from "@/components/screen";
import { IconButton, Text, Toolbar } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { useHasSidebar } from "@/lib/layout";

/** A page of the admin dashboard: Back, a big title, and a readable column. Admins only. */
export function AdminPage({ title, intro, right, children }: { title: string; intro?: string; right?: React.ReactNode; children: React.ReactNode }) {
  const top = useTopInset();
  const { user, ready } = useAuth();
  const sidebar = useHasSidebar();
  const back = () => (router.canGoBack() ? router.back() : router.replace(title === "Admin" ? "/" : "/admin"));
  return (
    <View className="flex-1 bg-background">
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingTop: top, paddingHorizontal: sidebar ? 40 : 18, paddingBottom: 100, width: "100%", maxWidth: 960 + 80, alignSelf: "center" }}
      >
        <Toolbar left={sidebar && title === "Admin" ? null : <IconButton icon="back" label="Back" onPress={back} />} right={right} />
        <Text variant="largeTitle" className="mb-2 mt-3">
          {title}
        </Text>
        {intro ? (
          <Text variant="callout" className="mb-5 text-muted-foreground" style={{ maxWidth: 640 }}>
            {intro}
          </Text>
        ) : null}
        {!ready ? null : user?.role !== "ADMIN" ? (
          <Empty title="Admins only" message="Ask an admin in the family if you need something changed here." />
        ) : (
          <View className="gap-6">{children}</View>
        )}
      </ScrollView>
    </View>
  );
}

/** A titled block on an admin page. */
export function Section({ title, footer, children }: { title: string; footer?: string; children: React.ReactNode }) {
  return (
    <View className="gap-2.5">
      <Text variant="title2">{title}</Text>
      {children}
      {footer ? (
        <Text variant="footnote" className="text-muted-foreground">
          {footer}
        </Text>
      ) : null}
    </View>
  );
}

/** Copy on the web, the share sheet on iPhone. Returns true when copied. */
export async function shareLink(url: string): Promise<boolean> {
  if (Platform.OS === "web") {
    try {
      await navigator.clipboard.writeText(url);
      return true;
    } catch {
      window.prompt("Copy this link", url);
      return false;
    }
  }
  await Share.share({ message: url, url });
  return false;
}

export function shortDate(iso: string | null | undefined) {
  if (!iso) return "never";
  const d = new Date(iso);
  const days = Math.floor((Date.now() - d.getTime()) / 86_400_000);
  if (days < 1) return "today";
  if (days === 1) return "yesterday";
  if (days < 30) return `${days} days ago`;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
}

export function futureDate(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
